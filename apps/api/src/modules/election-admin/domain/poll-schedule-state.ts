/**
 * PollScheduleState — the PollSchedule aggregate state machine.
 *
 *   SCHEDULED → OPEN ⇄ PAUSED → CLOSED
 *               OPEN ─────────→ CLOSED
 *               PAUSED ────────→ CLOSED
 *
 * CLOSED is terminal. Voting is only ever permitted while OPEN (PollWindowPolicy,
 * property P-EA1). Pure TypeScript — no framework / IO imports.
 * (data-model.md — PollSchedule.state)
 */

/** States of the {@link PollSchedule} aggregate. */
export enum PollScheduleState {
  /** Configured but not yet open (before openAt, or awaiting trigger). */
  SCHEDULED = "SCHEDULED",
  /** Voting is open (subject to the time window). */
  OPEN = "OPEN",
  /** Temporarily paused by an emergency control; voting suspended. */
  PAUSED = "PAUSED",
  /** Polls closed (terminal). */
  CLOSED = "CLOSED",
}

/** Terminal states that admit no further transitions. */
export const TERMINAL_POLL_STATES: readonly PollScheduleState[] = [PollScheduleState.CLOSED] as const;

/** Whether a poll state is terminal. */
export function isTerminalPollState(state: PollScheduleState): boolean {
  return TERMINAL_POLL_STATES.includes(state);
}
