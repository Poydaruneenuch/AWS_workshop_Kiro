/**
 * CentralPollingPort — Anti-Corruption Layer (ACL) contract for the Central
 * Polling System (ระบบคูหากลาง), used by the voter-registration unit for
 * real-time double-vote prevention (integration.md §3).
 *
 * Timeouts/outages are modelled **explicitly** via an `"unavailable"` status
 * (vs. `"ok"`) so the registration unit can implement the US-004 resilience
 * fallback — record "pending reconciliation" instead of rejecting the user,
 * then reconcile when the provider recovers. Calls are idempotent.
 *
 * Pure TypeScript — no framework / IO imports and no dependency on the domain
 * `Result` class.
 */

import type { VoterRef } from "../../kernel/voter-ref";

/** Channel through which a vote was cast. */
export type CentralPollingChannel = "online" | "polling-station";

/** Why the Central Polling System is unavailable. */
export type CentralPollingUnavailableReason =
  /** The request exceeded its deadline (drives the US-004 fallback). */
  | "timeout"
  /** A network/connection error occurred. */
  | "connection_error"
  /** The service reported itself as down / unhealthy. */
  | "service_down";

/** Outcome of {@link CentralPollingPort.checkAlreadyVoted}. Discriminated on `status`. */
export type CentralPollingCheckResult =
  | {
      /** The check completed authoritatively. */
      readonly status: "ok";
      /** Whether the voter has already voted (via any channel). */
      readonly hasVoted: boolean;
      /** Channel the existing vote was cast on, when `hasVoted` is true. */
      readonly channel?: CentralPollingChannel;
      /** When the check was performed (ISO-8601). */
      readonly checkedAt: string;
    }
  | {
      /** The Central Polling System could not be reached in time. */
      readonly status: "unavailable";
      /** Why it was unavailable (e.g. `"timeout"` → US-004 fallback). */
      readonly reason: CentralPollingUnavailableReason;
      /** Optional non-sensitive diagnostic message. */
      readonly message?: string;
    };

/** Outcome of {@link CentralPollingPort.markVotedOnline}. Discriminated on `status`. */
export type CentralPollingMarkResult =
  | {
      /** The mark completed authoritatively. */
      readonly status: "ok";
      /** True when the voter was already marked (idempotent replay). */
      readonly alreadyMarked: boolean;
      /** When the vote was marked online (ISO-8601). */
      readonly markedAt: string;
    }
  | {
      /** The Central Polling System could not be reached in time. */
      readonly status: "unavailable";
      /** Why it was unavailable (e.g. `"timeout"` → pending reconciliation). */
      readonly reason: CentralPollingUnavailableReason;
      /** Optional non-sensitive diagnostic message. */
      readonly message?: string;
    };

/** ACL port for the Central Polling System (real-time double-vote prevention). */
export interface CentralPollingPort {
  /** Checks whether the referenced voter has already voted (any channel). */
  checkAlreadyVoted(voterRef: VoterRef): Promise<CentralPollingCheckResult>;
  /** Idempotently marks the referenced voter as having voted online. */
  markVotedOnline(voterRef: VoterRef): Promise<CentralPollingMarkResult>;
}
