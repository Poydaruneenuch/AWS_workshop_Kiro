/**
 * MarkVoteCast — records that a voter cast a vote and reconciles it with central
 * polling (US-003). Driven by the `crypto.vote.submitted` event handler (Phase 3)
 * or any in-unit caller.
 *
 * Idempotent by construction (correctness.md P-VR1, D3-6): the
 * `unique(voterId, electionId)` constraint via
 * {@link VoteCastRepository.insertIfAbsent} is the source of truth, so repeated /
 * concurrent / multi-channel attempts never create a second recorded cast and
 * never re-publish. The state recorded depends on central polling:
 *   - central polling acknowledges  → {@link VoteCastState.CONFIRMED}
 *   - central polling unavailable    → {@link VoteCastState.PENDING_RECONCILIATION}
 *     (fallback — do NOT fail the cast; reconcile later, US-004)
 *
 * On a genuinely new record it notifies central polling (idempotent), publishes
 * `registration.vote.cast-recorded` (EventBus / outbox), and audits.
 *
 * Orchestration only: depends solely on ports + the domain. Pure TypeScript —
 * no framework / IO imports.
 */

import type { AuditWriter, Clock, EventBus } from "@election/shared-types";
import { ActorType } from "@election/shared-types";

import { AppError, Result, ok, err } from "../../../../core/domain";
import { NotFoundError } from "../../../../core/domain";
import { VoteCastState, VoteCastStatus, VoteChannel } from "../../domain";
import type { CentralPollingPort, VoteCastRepository, VoterRepository } from "../ports";
import { toEventEnvelope } from "../support/event-envelope";

/** Request to record a vote cast for a voter in an election. */
export interface MarkVoteCastRequest {
  /** Voter who cast the vote. */
  readonly voterId: string;
  /** Election the cast belongs to. */
  readonly electionId: string;
  /** Idempotency token from `crypto.vote.submitted`, when present. */
  readonly voteToken?: string | null;
  /** Channel the cast came through (defaults to ONLINE). */
  readonly channel?: VoteChannel;
}

/** Result of recording (or idempotently replaying) a vote cast. */
export interface MarkVoteCastResult {
  /** Voter the cast belongs to. */
  readonly voterId: string;
  /** Election the cast belongs to. */
  readonly electionId: string;
  /** The authoritative recorded state for `(voter, election)`. */
  readonly state: VoteCastState;
  /** Channel of the authoritative cast. */
  readonly channel: VoteChannel;
  /** True when this call hit an existing cast (idempotent replay — no publish). */
  readonly idempotent: boolean;
}

/** Collaborators required by {@link MarkVoteCast}. */
export interface MarkVoteCastDeps {
  readonly centralPolling: CentralPollingPort;
  readonly voters: VoterRepository;
  readonly voteCasts: VoteCastRepository;
  readonly eventBus: EventBus;
  readonly auditWriter: AuditWriter;
  readonly clock: Clock;
}

/** Use case: idempotently record a vote cast and reconcile with central polling. */
export class MarkVoteCast {
  constructor(private readonly deps: MarkVoteCastDeps) {}

  async execute(request: MarkVoteCastRequest): Promise<Result<MarkVoteCastResult, AppError>> {
    const channel = request.channel ?? VoteChannel.ONLINE;

    // (1) Fast idempotent path: an existing cast wins — no external call, no publish.
    const existing = await this.deps.voteCasts.findByVoterAndElection(
      request.voterId,
      request.electionId,
    );
    if (existing !== null) {
      return ok(this.toResult(existing, true));
    }

    // (2) Resolve the privacy-preserving VoterRef for central polling.
    const voter = await this.deps.voters.findById(request.voterId);
    if (voter === null) {
      return err(
        new NotFoundError("ไม่พบผู้ลงคะแนนสำหรับการบันทึกการใช้สิทธิ์", {
          details: { voterId: request.voterId, electionId: request.electionId },
        }),
      );
    }

    // (3) Notify central polling (idempotent). An outage → fallback to pending.
    const notify = await this.deps.centralPolling.markVotedOnline(voter);
    const now = this.deps.clock.now();
    const id = globalThis.crypto.randomUUID();
    const recordInput = {
      id,
      voterId: request.voterId,
      electionId: request.electionId,
      channel,
      voteToken: request.voteToken ?? null,
      recordedAt: now,
    };
    const status =
      notify.status === "ok"
        ? VoteCastStatus.recordConfirmed(recordInput)
        : VoteCastStatus.recordPending(recordInput);

    // (4) Insert-or-ignore on unique(voterId, electionId) — the idempotency boundary.
    const insert = await this.deps.voteCasts.insertIfAbsent(status);
    if (!insert.inserted) {
      // A concurrent writer won the race; honour the persisted row, do not publish.
      return ok(this.toResult(insert.current, true));
    }

    // (5) Genuinely new — publish the recorded event and audit.
    for (const event of status.pullDomainEvents()) {
      await this.deps.eventBus.publish(toEventEnvelope(event));
    }

    await this.deps.auditWriter.record({
      actorType: ActorType.VOTER,
      action: "VoteCastRecorded",
      entityRef: request.electionId,
      metadata: {
        voterId: request.voterId,
        channel,
        state: status.state,
        centralPolling: notify.status,
      },
    });

    return ok(this.toResult(status, false));
  }

  private toResult(status: VoteCastStatus, idempotent: boolean): MarkVoteCastResult {
    return {
      voterId: status.voterId,
      electionId: status.electionId,
      state: status.state,
      channel: status.channel,
      idempotent,
    };
  }
}
