/**
 * BallotSessionStatus — the ballot session state machine.
 *
 *   DRAFT → CONFIRMED
 *
 * CONFIRMED is terminal and immutable: once confirmed, a session never
 * regresses to DRAFT and its selections/receipt never change (P-BV2).
 *
 * Pure TypeScript — no framework / IO imports.
 */

/** States of the {@link BallotSession} aggregate. */
export enum BallotSessionStatus {
  /** Selections are being made; mutable. */
  DRAFT = "DRAFT",
  /** Ballot confirmed and sealed; terminal and immutable. */
  CONFIRMED = "CONFIRMED",
}

/** Terminal states that admit no further transitions. */
export const TERMINAL_BALLOT_SESSION_STATES: readonly BallotSessionStatus[] = [
  BallotSessionStatus.CONFIRMED,
] as const;

/** Whether a status is terminal. */
export function isTerminalBallotSessionStatus(status: BallotSessionStatus): boolean {
  return TERMINAL_BALLOT_SESSION_STATES.includes(status);
}
