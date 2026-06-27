/**
 * CheckDoubleVote — the application-layer implementation of the *provided* sync
 * port {@link DoubleVoteCheckPort}, consumed in-process by ballot-voting (later)
 * for real-time double-vote prevention (US-003 / US-004).
 *
 * Decision (components.md, api-spec.md):
 *   - central polling reports a prior cast  → {@link DoubleVoteDecision.REJECTED_BOOTH}
 *   - central polling reports no prior cast → {@link DoubleVoteDecision.ALLOWED}
 *   - central polling unavailable (timeout) → {@link DoubleVoteDecision.FALLBACK_PENDING}
 *
 * Resilience-first (D3-3 / D3-4): a timeout / outage NEVER rejects the voter —
 * it returns FALLBACK_PENDING so the ballot can still be recorded as pending and
 * reconciled later. An unknown voter is an exceptional caller error and throws
 * {@link NotFoundError}.
 *
 * Pure TypeScript — no framework / IO imports.
 */

import { NotFoundError } from "../../../../core/domain";
import type { CentralPollingPort, DoubleVoteCheckPort, DoubleVoteCheckResult, VoterRepository } from "../ports";
import { DoubleVoteDecision } from "../ports";

/** Collaborators required by {@link CheckDoubleVote}. */
export interface CheckDoubleVoteDeps {
  readonly centralPolling: CentralPollingPort;
  readonly voters: VoterRepository;
}

/** Use case / provided port: real-time double-vote check via central polling. */
export class CheckDoubleVote implements DoubleVoteCheckPort {
  constructor(private readonly deps: CheckDoubleVoteDeps) {}

  async checkAllowed(voterId: string, electionId: string): Promise<DoubleVoteCheckResult> {
    // Resolve the privacy-preserving VoterRef the central-polling ACL expects.
    const voter = await this.deps.voters.findById(voterId);
    if (voter === null) {
      throw new NotFoundError("ไม่พบผู้ลงคะแนนสำหรับการตรวจสอบการลงคะแนนซ้ำ", {
        details: { voterId, electionId },
      });
    }

    const result = await this.deps.centralPolling.checkAlreadyVoted(voter);

    // Timeout / outage → fallback (do NOT reject the user) — US-004.
    if (result.status === "unavailable") {
      return { decision: DoubleVoteDecision.FALLBACK_PENDING };
    }

    if (result.hasVoted) {
      return {
        decision: DoubleVoteDecision.REJECTED_BOOTH,
        ...(result.channel === undefined ? {} : { channel: result.channel }),
        checkedAt: result.checkedAt,
      };
    }

    return { decision: DoubleVoteDecision.ALLOWED, checkedAt: result.checkedAt };
  }
}
