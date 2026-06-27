/**
 * DoubleVoteCheckPort — the *provided* in-process sync port that ballot-voting
 * consumes (later) to enforce real-time double-vote prevention before accepting
 * a ballot (US-003 / US-004).
 *
 * Unlike the consumed ports (repositories / cache / ACL) this contract is
 * *implemented* inside this application layer ({@link CheckDoubleVote}) and
 * exported for cross-unit use — mirroring election-admin's
 * `ElectionConfigQueryPort`. Keeping the contract here lets consumers depend on
 * a stable interface while the implementation talks to the central-polling ACL.
 *
 * Resilience-first (D3-3 / D3-4): a central-polling timeout / outage MUST NOT
 * reject the voter — it resolves to {@link DoubleVoteDecision.FALLBACK_PENDING}
 * so the ballot can still be cast and reconciled later (US-004).
 *
 * Pure TypeScript — no framework / IO imports.
 */

import type { CentralPollingChannel } from "@election/shared-types";

/** The real-time double-vote decision for a `(voter, election)` pair. */
export enum DoubleVoteDecision {
  /** Central polling confirmed no prior cast — the voter may proceed. */
  ALLOWED = "ALLOWED",
  /** Central polling reported a prior booth cast — reject this attempt. */
  REJECTED_BOOTH = "REJECTED_BOOTH",
  /**
   * Central polling was unavailable (timeout / outage) — do NOT reject; allow
   * the cast to be recorded as pending and reconcile later (US-004 fallback).
   */
  FALLBACK_PENDING = "FALLBACK_PENDING",
}

/** Outcome of a {@link DoubleVoteCheckPort.checkAllowed} call. */
export interface DoubleVoteCheckResult {
  /** The decision the caller must honour. */
  readonly decision: DoubleVoteDecision;
  /** Channel of the conflicting cast, when `decision` is REJECTED_BOOTH. */
  readonly channel?: CentralPollingChannel;
  /** When central polling was consulted (ISO-8601), when available. */
  readonly checkedAt?: string;
}

/**
 * Synchronous, in-process double-vote check consumed by ballot-voting. The
 * caller supplies only the opaque `voterId` and `electionId`; the implementation
 * resolves the rest. May throw `NotFoundError` (foundation) when the voter is
 * unknown — but never for a central-polling outage (that is FALLBACK_PENDING).
 */
export interface DoubleVoteCheckPort {
  /** Resolves the real-time double-vote decision for `(voterId, electionId)`. */
  checkAllowed(voterId: string, electionId: string): Promise<DoubleVoteCheckResult>;
}
