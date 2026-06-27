/**
 * TallySessionState — the tally session state machine.
 *
 *   READY → COLLECTING_SHARES → DECRYPTED → PUBLISHED
 *
 * Transitions are MONOTONIC: a session never regresses to an earlier state, and
 * `PUBLISHED` is terminal (admits no further transitions). The aggregate
 * ({@link TallySession}) enforces the allowed edges and rejects regressions /
 * skips, returning a `Result` (US-013 lifecycle).
 *
 * Pure TypeScript — no framework / IO imports.
 */

/** States of the {@link TallySession} aggregate. */
export enum TallySessionState {
  /** Session created; awaiting trustee key-share submissions. */
  READY = "READY",
  /** Collecting trustee partial decryptions (key shares). */
  COLLECTING_SHARES = "COLLECTING_SHARES",
  /** Homomorphic totals decrypted; results computed but not yet public. */
  DECRYPTED = "DECRYPTED",
  /** Results published (universal-verifiability transcript released). Terminal. */
  PUBLISHED = "PUBLISHED",
}

/** Monotonic rank used to detect regressions (lower = earlier in the lifecycle). */
const STATE_RANK: Readonly<Record<TallySessionState, number>> = {
  [TallySessionState.READY]: 0,
  [TallySessionState.COLLECTING_SHARES]: 1,
  [TallySessionState.DECRYPTED]: 2,
  [TallySessionState.PUBLISHED]: 3,
};

/** Terminal states that admit no further transitions. */
export const TERMINAL_TALLY_SESSION_STATES: readonly TallySessionState[] = [
  TallySessionState.PUBLISHED,
] as const;

/** The monotonic rank of a state (0 = READY … 3 = PUBLISHED). */
export function tallySessionStateRank(state: TallySessionState): number {
  return STATE_RANK[state];
}

/** Whether a state is terminal (PUBLISHED). */
export function isTerminalTallySessionState(state: TallySessionState): boolean {
  return TERMINAL_TALLY_SESSION_STATES.includes(state);
}

/**
 * The explicitly allowed forward edges of the state machine. `COLLECTING_SHARES`
 * may be re-entered (collecting additional shares) without advancing.
 */
const ALLOWED_TRANSITIONS: Readonly<Record<TallySessionState, readonly TallySessionState[]>> = {
  [TallySessionState.READY]: [TallySessionState.COLLECTING_SHARES],
  [TallySessionState.COLLECTING_SHARES]: [
    TallySessionState.COLLECTING_SHARES,
    TallySessionState.DECRYPTED,
  ],
  [TallySessionState.DECRYPTED]: [TallySessionState.PUBLISHED],
  [TallySessionState.PUBLISHED]: [],
};

/** Whether `from → to` is an allowed (monotonic, non-skipping) transition. */
export function canTransitionTallySessionState(
  from: TallySessionState,
  to: TallySessionState,
): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}
