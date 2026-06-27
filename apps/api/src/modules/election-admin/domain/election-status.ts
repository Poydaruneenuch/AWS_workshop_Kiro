/**
 * ElectionStatus — the Election aggregate lifecycle state machine.
 *
 *   DRAFT → CONFIGURED → ACTIVE → CLOSED
 *
 * Transitions are linear and one-way; CLOSED is terminal. Pure TypeScript —
 * no framework / IO imports. (data-model.md — Election.status)
 */

/** States of the {@link Election} aggregate. */
export enum ElectionStatus {
  /** Being set up; candidates/districts not yet complete. */
  DRAFT = "DRAFT",
  /** Candidates configured and validated; ready to activate. */
  CONFIGURED = "CONFIGURED",
  /** Live election (polls may open within the schedule). */
  ACTIVE = "ACTIVE",
  /** Election finished (terminal). */
  CLOSED = "CLOSED",
}

/** Terminal states that admit no further transitions. */
export const TERMINAL_ELECTION_STATES: readonly ElectionStatus[] = [ElectionStatus.CLOSED] as const;

/** Whether an election status is terminal. */
export function isTerminalElectionStatus(status: ElectionStatus): boolean {
  return TERMINAL_ELECTION_STATES.includes(status);
}
