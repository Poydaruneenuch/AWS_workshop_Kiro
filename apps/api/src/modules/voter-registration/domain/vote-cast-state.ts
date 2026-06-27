/**
 * VoteCastState — the VoteCastStatus state machine.
 *
 *   PENDING_RECONCILIATION → CONFIRMED          (real-time confirmation)
 *                          → RECONCILED          (reconciled, no booth conflict)
 *                          → DUPLICATE_DETECTED  (booth conflict — double vote)
 *
 * CONFIRMED, RECONCILED and DUPLICATE_DETECTED are terminal.
 * CONFIRMED and RECONCILED are the only states that count as a recorded cast
 * (the "one person, one vote" invariant — correctness.md P-VR1). Pure TypeScript
 * — no framework / IO imports. (data-model.md — VoteCastStatus.state, D3-4)
 */

/** States of the {@link VoteCastStatus} aggregate. */
export enum VoteCastState {
  /**
   * Recorded but not yet reconciled with central polling (e.g. the booth system
   * was unavailable at cast time → fallback). Awaiting reconciliation.
   */
  PENDING_RECONCILIATION = "PENDING_RECONCILIATION",
  /** Confirmed in real time (central polling reported no prior booth cast). */
  CONFIRMED = "CONFIRMED",
  /** Reconciled after the fact with no conflicting booth cast (valid). */
  RECONCILED = "RECONCILED",
  /** Reconciliation found a conflicting booth cast — a double-vote attempt. */
  DUPLICATE_DETECTED = "DUPLICATE_DETECTED",
}

/** Terminal states that admit no further transitions. */
export const TERMINAL_VOTE_CAST_STATES: readonly VoteCastState[] = [
  VoteCastState.CONFIRMED,
  VoteCastState.RECONCILED,
  VoteCastState.DUPLICATE_DETECTED,
] as const;

/**
 * States that count as a single recorded (valid) cast for the double-vote
 * invariant: a vote is "recorded" once it is CONFIRMED or RECONCILED.
 * DUPLICATE_DETECTED is a rejected attempt and never counts.
 */
export const RECORDED_VOTE_CAST_STATES: readonly VoteCastState[] = [
  VoteCastState.CONFIRMED,
  VoteCastState.RECONCILED,
] as const;

/** Whether a state is terminal (no further transitions allowed). */
export function isTerminalVoteCastState(state: VoteCastState): boolean {
  return TERMINAL_VOTE_CAST_STATES.includes(state);
}

/** Whether a state counts as a single recorded valid cast (CONFIRMED | RECONCILED). */
export function isRecordedVoteCastState(state: VoteCastState): boolean {
  return RECORDED_VOTE_CAST_STATES.includes(state);
}
