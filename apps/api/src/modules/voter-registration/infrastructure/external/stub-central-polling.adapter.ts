/**
 * StubCentralPollingAdapter — Anti-Corruption Layer (ACL) implementation of
 * {@link CentralPollingPort} for the Central Polling System (ระบบคูหากลาง),
 * used by voter-registration for real-time double-vote prevention
 * (US-003 / US-004, integration.md §3).
 *
 * ## Current status: STUB (deterministic, self-contained)
 * No Central Polling specification or credentials are available yet
 * (resources.md; design Risk #1, decision D3-1). This adapter is a
 * **production-shaped** deterministic stub: it tracks who has voted in memory
 * and answers the port's discriminated-union results, so the double-vote /
 * fallback flow is exercisable end-to-end today. It is intentionally distinct
 * from the foundation test mock
 * (`apps/api/src/test/mocks/external/central-polling.mock.ts`) — this adapter is
 * the production seam carrying the real resilience behaviour (timeout +
 * idempotency); swapping the in-memory backend for a live client is a wiring
 * change only.
 *
 * ## 2s timeout → fallback (D3-3, design Risk #1)
 * Both `checkAlreadyVoted` and `markVotedOnline` run the (simulated) backend
 * call under a hard {@link DEFAULT_CENTRAL_POLLING_TIMEOUT_MS} (2s) deadline.
 * When the backend exceeds the deadline the adapter resolves to the explicit
 * `"unavailable"` arm with `reason: "timeout"` rather than rejecting the voter —
 * the application maps that to the US-004 "pending reconciliation" fallback.
 * The real adapter will wrap its HTTP client with this same deadline.
 *
 * ## Idempotency
 * `markVotedOnline` is idempotent: marking a voter who is already recorded
 * reports `alreadyMarked: true` and never double-records. `checkAlreadyVoted` is
 * a pure read. Repeated / concurrent / retried calls are therefore safe.
 *
 * ## Simulating delay / outage (for tests)
 * - `simulatedLatencyMs` injects backend latency; set it ≥ the timeout to drive
 *   the timeout → unavailable path deterministically.
 * - `unavailable` short-circuits every call to the `"unavailable"` arm with the
 *   configured `unavailableReason` (default `"timeout"`).
 *
 * Outbound adapter — framework / IO is allowed here; the application layer
 * depends only on the {@link CentralPollingPort} interface.
 */
import {
  type CentralPollingChannel,
  type CentralPollingCheckResult,
  type CentralPollingMarkResult,
  type CentralPollingPort,
  type CentralPollingUnavailableReason,
  type VoterRef,
} from "@election/shared-types";

/** Hard request deadline for Central Polling calls (D3-3). */
export const DEFAULT_CENTRAL_POLLING_TIMEOUT_MS = 2_000;

/** Construction options for {@link StubCentralPollingAdapter}. */
export interface StubCentralPollingAdapterOptions {
  /** Request deadline in ms before a call resolves to timeout (default 2000). */
  readonly timeoutMs?: number;
  /**
   * Injected backend latency in ms (default 0). When `≥ timeoutMs` every call
   * resolves to the `"unavailable"` (`timeout`) arm — used to exercise US-004.
   */
  readonly simulatedLatencyMs?: number;
  /** Start in "unavailable" mode (every call returns `status: "unavailable"`). */
  readonly unavailable?: boolean;
  /** Reason advertised while unavailable (default "timeout" → US-004 fallback). */
  readonly unavailableReason?: CentralPollingUnavailableReason;
  /** Voter ids already recorded as voted, with the channel used. */
  readonly votedVoters?: Readonly<Record<string, CentralPollingChannel>>;
  /** Fixed clock instant (ISO-8601) for `checkedAt` / `markedAt`. */
  readonly nowIso?: string;
}

/** Default deterministic clock instant. */
const DEFAULT_NOW_ISO = "2026-01-01T00:00:00.000Z";

/** Sentinel resolved by the deadline race when the backend is too slow. */
const TIMED_OUT = Symbol("central-polling-timeout");

export class StubCentralPollingAdapter implements CentralPollingPort {
  private readonly voted = new Map<string, CentralPollingChannel>();
  private readonly timeoutMs: number;
  private readonly nowIso: string;
  private simulatedLatencyMs: number;
  private unavailable: boolean;
  private unavailableReason: CentralPollingUnavailableReason;

  constructor(options: StubCentralPollingAdapterOptions = {}) {
    for (const [voterId, channel] of Object.entries(options.votedVoters ?? {})) {
      this.voted.set(voterId, channel);
    }
    this.timeoutMs = options.timeoutMs ?? DEFAULT_CENTRAL_POLLING_TIMEOUT_MS;
    this.simulatedLatencyMs = options.simulatedLatencyMs ?? 0;
    this.nowIso = options.nowIso ?? DEFAULT_NOW_ISO;
    this.unavailable = options.unavailable ?? false;
    this.unavailableReason = options.unavailableReason ?? "timeout";
  }

  /** Toggles the "unavailable" failure mode and its reason (test convenience). */
  setUnavailable(
    unavailable: boolean,
    reason: CentralPollingUnavailableReason = "timeout",
  ): void {
    this.unavailable = unavailable;
    this.unavailableReason = reason;
  }

  /** Injects backend latency (ms). `≥ timeoutMs` forces the timeout path. */
  setSimulatedLatencyMs(latencyMs: number): void {
    this.simulatedLatencyMs = Math.max(0, latencyMs);
  }

  /** Seeds a voter as already-voted via the given channel (test convenience). */
  seedVoted(voterRef: VoterRef, channel: CentralPollingChannel = "polling-station"): void {
    this.voted.set(voterRef.voterId, channel);
  }

  /** {@inheritDoc CentralPollingPort.checkAlreadyVoted} */
  async checkAlreadyVoted(voterRef: VoterRef): Promise<CentralPollingCheckResult> {
    if (this.unavailable) {
      return this.unavailableCheck();
    }
    // TODO: replace the simulated backend with a real HTTP call (kept under the
    // same deadline). The deadline is authoritative regardless of backend impl.
    const completed = await this.underDeadline(() => this.resolveCheck(voterRef));
    return completed === TIMED_OUT ? this.unavailableCheck("timeout") : completed;
  }

  /** {@inheritDoc CentralPollingPort.markVotedOnline} */
  async markVotedOnline(voterRef: VoterRef): Promise<CentralPollingMarkResult> {
    if (this.unavailable) {
      return this.unavailableMark();
    }
    const completed = await this.underDeadline(() => this.resolveMark(voterRef));
    return completed === TIMED_OUT ? this.unavailableMark("timeout") : completed;
  }

  // -- Internals ------------------------------------------------------------

  /**
   * Runs `op` (the simulated backend) under {@link timeoutMs}. Resolves to the
   * op's value when it completes in time, or {@link TIMED_OUT} when the deadline
   * fires first. The losing timer is always cleared so no handle leaks.
   */
  private async underDeadline<R>(op: () => Promise<R>): Promise<R | typeof TIMED_OUT> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<typeof TIMED_OUT>((resolve) => {
      timer = setTimeout(() => resolve(TIMED_OUT), this.timeoutMs);
    });
    try {
      return await Promise.race([op(), deadline]);
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  /** Simulated backend read — honours the injected latency. */
  private async resolveCheck(voterRef: VoterRef): Promise<CentralPollingCheckResult> {
    await this.simulateLatency();
    const channel = this.voted.get(voterRef.voterId);
    if (channel) {
      return { status: "ok", hasVoted: true, channel, checkedAt: this.nowIso };
    }
    return { status: "ok", hasVoted: false, checkedAt: this.nowIso };
  }

  /** Simulated backend write — idempotent, honours the injected latency. */
  private async resolveMark(voterRef: VoterRef): Promise<CentralPollingMarkResult> {
    await this.simulateLatency();
    const alreadyMarked = this.voted.has(voterRef.voterId);
    if (!alreadyMarked) {
      this.voted.set(voterRef.voterId, "online");
    }
    return { status: "ok", alreadyMarked, markedAt: this.nowIso };
  }

  /** Sleeps for the configured backend latency (no-op when zero). */
  private simulateLatency(): Promise<void> {
    if (this.simulatedLatencyMs <= 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => setTimeout(resolve, this.simulatedLatencyMs));
  }

  private unavailableCheck(
    reason: CentralPollingUnavailableReason = this.unavailableReason,
  ): CentralPollingCheckResult {
    return {
      status: "unavailable",
      reason,
      message: "central-polling stub is unavailable",
    };
  }

  private unavailableMark(
    reason: CentralPollingUnavailableReason = this.unavailableReason,
  ): CentralPollingMarkResult {
    return {
      status: "unavailable",
      reason,
      message: "central-polling stub is unavailable",
    };
  }
}
