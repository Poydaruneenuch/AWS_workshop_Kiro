/**
 * ReconcilePendingVotes — resolves `PENDING_RECONCILIATION` casts against a fresh
 * central-polling snapshot (US-004). Backs both the scheduled job and the manual
 * `POST /api/v1/voter/admin/reconcile` endpoint.
 *
 * Flow (components.md, api-spec.md): fetch pending casts → query central polling
 * per voter → apply the pure {@link ReconciliationPolicy} →
 *   - a conflicting booth cast → {@link VoteCastState.DUPLICATE_DETECTED} + audit/alert
 *   - no conflict              → {@link VoteCastState.RECONCILED}
 * A cast whose voter is unresolved, or whose central-polling lookup is still
 * unavailable, is left PENDING (retried next run).
 *
 * Idempotent (correctness.md P-VR2): terminal casts are no longer pending, so a
 * re-run on the same snapshot yields the same terminal states — a stable
 * fixpoint with no regression.
 *
 * Orchestration only: depends solely on ports + the domain. Pure TypeScript —
 * no framework / IO imports.
 */

import type { AuditWriter, Clock } from "@election/shared-types";
import { ActorType } from "@election/shared-types";

import { AppError, Result, ok, err } from "../../../../core/domain";
import { ReconciliationPolicy, VoteCastState, VoteCastStatus } from "../../domain";
import type { CentralPollingPort, VoteCastRepository, VoterRepository } from "../ports";

/** Request to reconcile pending casts, optionally scoped to one election. */
export interface ReconcilePendingVotesRequest {
  /** Election to scope the scan to; omit to reconcile across all elections. */
  readonly electionId?: string;
}

/** Summary of a reconciliation run (api-spec.md). */
export interface ReconcilePendingVotesResult {
  /** Total pending casts fetched and examined. */
  readonly scanned: number;
  /** Count resolved to RECONCILED (no booth conflict). */
  readonly reconciled: number;
  /** Count resolved to DUPLICATE_DETECTED (booth conflict). */
  readonly duplicatesDetected: number;
}

/** Collaborators required by {@link ReconcilePendingVotes}. */
export interface ReconcilePendingVotesDeps {
  readonly centralPolling: CentralPollingPort;
  readonly voters: VoterRepository;
  readonly voteCasts: VoteCastRepository;
  readonly auditWriter: AuditWriter;
  readonly clock: Clock;
}

/** `(voterId, electionId)` composite key — matches {@link ReconciliationPolicy}. */
function castKey(voterId: string, electionId: string): string {
  return `${voterId}::${electionId}`;
}

/** Use case: reconcile pending vote casts against central polling. */
export class ReconcilePendingVotes {
  constructor(private readonly deps: ReconcilePendingVotesDeps) {}

  async execute(
    request: ReconcilePendingVotesRequest = {},
  ): Promise<Result<ReconcilePendingVotesResult, AppError>> {
    const pending = await this.deps.voteCasts.listPending(request.electionId);

    // First pass: query central polling for each pending cast we can resolve.
    // A booth ("polling-station") cast is the conflict that drives DUPLICATE.
    const reachable: VoteCastStatus[] = [];
    const boothKeys = new Set<string>();
    for (const cast of pending) {
      const voter = await this.deps.voters.findById(cast.voterId);
      if (voter === null) {
        continue; // cannot resolve the voter — leave pending for a later run
      }
      const snapshot = await this.deps.centralPolling.checkAlreadyVoted(voter);
      if (snapshot.status === "unavailable") {
        continue; // still unavailable — leave pending
      }
      reachable.push(cast);
      if (snapshot.hasVoted && snapshot.channel === "polling-station") {
        boothKeys.add(castKey(cast.voterId, cast.electionId));
      }
    }

    // Second pass: apply the pure policy and persist the terminal transition.
    const now = this.deps.clock.now();
    let reconciled = 0;
    let duplicatesDetected = 0;

    for (const cast of reachable) {
      const target = ReconciliationPolicy.resolveState(
        { voterId: cast.voterId, electionId: cast.electionId, state: cast.state },
        boothKeys,
      );

      if (target === VoteCastState.DUPLICATE_DETECTED) {
        const transition = cast.markDuplicate(now);
        if (transition.isErr()) {
          return err(transition.error);
        }
        await this.deps.voteCasts.save(cast);
        duplicatesDetected += 1;

        // Booth conflict → audit trail + alert (US-004).
        await this.deps.auditWriter.record({
          actorType: ActorType.SYSTEM,
          action: "DuplicateVoteDetected",
          entityRef: cast.electionId,
          metadata: { voterId: cast.voterId, channel: cast.channel },
        });
      } else if (target === VoteCastState.RECONCILED) {
        const transition = cast.reconcileConfirmed(now);
        if (transition.isErr()) {
          return err(transition.error);
        }
        await this.deps.voteCasts.save(cast);
        reconciled += 1;
      }
    }

    return ok({ scanned: pending.length, reconciled, duplicatesDetected });
  }
}
