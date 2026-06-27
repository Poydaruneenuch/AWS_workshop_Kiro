/**
 * InMemoryCentralPolling — deterministic mock {@link CentralPollingPort} for
 * development and testing (task 11.2). Tracks who has voted in memory and
 * supports an explicit "unavailable"/timeout mode so the voter-registration
 * unit can exercise the US-004 resilience fallback (pending reconciliation).
 *
 * Calls are idempotent: re-marking a voter reports `alreadyMarked: true`.
 * Test infrastructure only — safe placeholder data.
 */

import {
  type CentralPollingChannel,
  type CentralPollingCheckResult,
  type CentralPollingMarkResult,
  type CentralPollingPort,
  type CentralPollingUnavailableReason,
  type VoterRef,
} from "@election/shared-types";

/** Construction options for {@link InMemoryCentralPolling}. */
export interface InMemoryCentralPollingOptions {
  /** Start in "unavailable" mode (every call returns `status: "unavailable"`). */
  readonly unavailable?: boolean;
  /** Reason advertised while unavailable (default "timeout" → US-004 fallback). */
  readonly unavailableReason?: CentralPollingUnavailableReason;
  /** Voter ids already recorded as voted, with the channel used. */
  readonly votedVoters?: Readonly<Record<string, CentralPollingChannel>>;
  /** Fixed clock base; defaults to a constant ISO instant. */
  readonly nowIso?: string;
}

const DEFAULT_NOW_ISO = "2026-01-01T00:00:00.000Z";

export class InMemoryCentralPolling implements CentralPollingPort {
  private readonly voted = new Map<string, CentralPollingChannel>();
  private readonly nowIso: string;
  private unavailable: boolean;
  private unavailableReason: CentralPollingUnavailableReason;

  constructor(options: InMemoryCentralPollingOptions = {}) {
    for (const [voterId, channel] of Object.entries(options.votedVoters ?? {})) {
      this.voted.set(voterId, channel);
    }
    this.nowIso = options.nowIso ?? DEFAULT_NOW_ISO;
    this.unavailable = options.unavailable ?? false;
    this.unavailableReason = options.unavailableReason ?? "timeout";
  }

  /** Toggles the "unavailable" failure mode and its reason. */
  setUnavailable(unavailable: boolean, reason: CentralPollingUnavailableReason = "timeout"): void {
    this.unavailable = unavailable;
    this.unavailableReason = reason;
  }

  /** Seeds a voter as already-voted via the given channel. */
  seedVoted(voterRef: VoterRef, channel: CentralPollingChannel = "polling-station"): void {
    this.voted.set(voterRef.voterId, channel);
  }

  async checkAlreadyVoted(voterRef: VoterRef): Promise<CentralPollingCheckResult> {
    if (this.unavailable) {
      return {
        status: "unavailable",
        reason: this.unavailableReason,
        message: "central-polling mock is in unavailable mode",
      };
    }

    const channel = this.voted.get(voterRef.voterId);
    if (channel) {
      return { status: "ok", hasVoted: true, channel, checkedAt: this.nowIso };
    }
    return { status: "ok", hasVoted: false, checkedAt: this.nowIso };
  }

  async markVotedOnline(voterRef: VoterRef): Promise<CentralPollingMarkResult> {
    if (this.unavailable) {
      return {
        status: "unavailable",
        reason: this.unavailableReason,
        message: "central-polling mock is in unavailable mode",
      };
    }

    const alreadyMarked = this.voted.has(voterRef.voterId);
    if (!alreadyMarked) {
      this.voted.set(voterRef.voterId, "online");
    }
    return { status: "ok", alreadyMarked, markedAt: this.nowIso };
  }
}
