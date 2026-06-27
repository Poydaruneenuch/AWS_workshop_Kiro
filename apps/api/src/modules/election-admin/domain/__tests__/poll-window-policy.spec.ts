import { describe, expect, it } from "vitest";

import { PollScheduleState } from "../poll-schedule-state";
import { PollWindowPolicy } from "../poll-window-policy";

const OPEN_AT = new Date("2026-06-25T08:00:00.000Z");
const CLOSE_AT = new Date("2026-06-25T17:00:00.000Z");

describe("PollWindowPolicy.isVotingOpen", () => {
  it("open only when state OPEN and now in [openAt, closeAt]", () => {
    const sched = { state: PollScheduleState.OPEN, openAt: OPEN_AT, closeAt: CLOSE_AT };
    const mid = new Date("2026-06-25T12:00:00.000Z");
    expect(PollWindowPolicy.isVotingOpen(sched, mid)).toBe(true);
  });

  it("boundaries are inclusive", () => {
    const sched = { state: PollScheduleState.OPEN, openAt: OPEN_AT, closeAt: CLOSE_AT };
    expect(PollWindowPolicy.isVotingOpen(sched, OPEN_AT)).toBe(true);
    expect(PollWindowPolicy.isVotingOpen(sched, CLOSE_AT)).toBe(true);
  });

  it("closed just outside the window", () => {
    const sched = { state: PollScheduleState.OPEN, openAt: OPEN_AT, closeAt: CLOSE_AT };
    expect(PollWindowPolicy.isVotingOpen(sched, new Date(OPEN_AT.getTime() - 1))).toBe(false);
    expect(PollWindowPolicy.isVotingOpen(sched, new Date(CLOSE_AT.getTime() + 1))).toBe(false);
  });

  it("never open in SCHEDULED, PAUSED or CLOSED even within the window", () => {
    const mid = new Date("2026-06-25T12:00:00.000Z");
    for (const state of [PollScheduleState.SCHEDULED, PollScheduleState.PAUSED, PollScheduleState.CLOSED]) {
      expect(PollWindowPolicy.isVotingOpen({ state, openAt: OPEN_AT, closeAt: CLOSE_AT }, mid)).toBe(false);
    }
  });
});
