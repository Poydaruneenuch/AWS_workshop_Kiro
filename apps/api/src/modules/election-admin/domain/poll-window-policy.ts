/**
 * PollWindowPolicy — pure domain service deciding whether voting is open.
 *
 * Rule (components.md / correctness.md — property P-EA1): voting is open at
 * instant `now` iff the schedule's state is OPEN AND `now` lies within
 * [openAt, closeAt] (both boundaries inclusive). Every other case — SCHEDULED,
 * PAUSED, CLOSED, or `now` outside the window — is closed.
 *
 * Deterministic: the caller supplies `now` (a {@link Clock} value); the policy
 * never reads system time. Operates on a structural view so it works equally on
 * a {@link PollSchedule} aggregate or a plain snapshot. Pure TypeScript — no
 * framework / IO imports.
 */

import { PollScheduleState } from "./poll-schedule-state";

/**
 * The minimal structural view the policy needs. Both the {@link PollSchedule}
 * aggregate (via its getters) and a plain `{ state, openAt, closeAt }` object
 * satisfy this.
 */
export interface PollWindowView {
  /** Current schedule state. */
  readonly state: PollScheduleState;
  /** Window open instant. */
  readonly openAt: Date;
  /** Window close instant. */
  readonly closeAt: Date;
}

/** Pure poll-window decision logic (no mutable state, no IO). */
export class PollWindowPolicy {
  /**
   * Whether voting is open for `schedule` at instant `now`.
   *
   * @returns `true` iff `schedule.state === OPEN` and
   *          `openAt ≤ now ≤ closeAt` (inclusive boundaries).
   */
  static isVotingOpen(schedule: PollWindowView, now: Date): boolean {
    if (schedule.state !== PollScheduleState.OPEN) {
      return false;
    }
    const t = now.getTime();
    return t >= schedule.openAt.getTime() && t <= schedule.closeAt.getTime();
  }
}
