import { describe, it, expect } from "vitest";
import fc from "fast-check";

import { PollScheduleState } from "../poll-schedule-state";
import { PollWindowPolicy, type PollWindowView } from "../index";

/**
 * P-EA1 — Poll-window enforcement (correctness.md, validates US-020).
 *
 * For ANY schedule (any state, any valid `openAt < closeAt` window) and ANY
 * instant `now`, voting is open iff:
 *   - state === OPEN, AND
 *   - openAt ≤ now ≤ closeAt   (both boundaries inclusive)
 * Every other case must be closed (SCHEDULED / PAUSED / CLOSED, or `now`
 * outside the window).
 *
 * Deterministic: a Clock value (`now`) is supplied; the policy reads no system
 * time. 300 runs with shrinking (Test Configuration in correctness.md).
 */

const MIN = new Date("2000-01-01T00:00:00.000Z").getTime();
const MAX = new Date("2100-01-01T00:00:00.000Z").getTime();

/** Arbitrary schedule view: any state with a valid `openAt < closeAt` window. */
const scheduleArb: fc.Arbitrary<PollWindowView> = fc
  .record({
    openMs: fc.integer({ min: MIN, max: MAX - 1 }),
    durationMs: fc.integer({ min: 1, max: 365 * 24 * 60 * 60 * 1000 }),
    state: fc.constantFrom(
      PollScheduleState.SCHEDULED,
      PollScheduleState.OPEN,
      PollScheduleState.PAUSED,
      PollScheduleState.CLOSED,
    ),
  })
  .map(({ openMs, durationMs, state }) => ({
    state,
    openAt: new Date(openMs),
    closeAt: new Date(Math.min(openMs + durationMs, MAX)),
  }));

describe("P-EA1: Poll-window enforcement", () => {
  it("voting is open iff state OPEN and now within the inclusive window", () => {
    fc.assert(
      fc.property(scheduleArb, fc.date({ min: new Date(MIN), max: new Date(MAX) }), (sched, now) => {
        const open = PollWindowPolicy.isVotingOpen(sched, now);
        const expected =
          sched.state === PollScheduleState.OPEN &&
          now.getTime() >= sched.openAt.getTime() &&
          now.getTime() <= sched.closeAt.getTime();
        expect(open).toBe(expected);
      }),
      { numRuns: 300 },
    );
  });

  it("is never open in SCHEDULED, PAUSED or CLOSED, regardless of now", () => {
    const nonOpen = scheduleArb.filter((s) => s.state !== PollScheduleState.OPEN);
    fc.assert(
      fc.property(nonOpen, fc.date({ min: new Date(MIN), max: new Date(MAX) }), (sched, now) => {
        expect(PollWindowPolicy.isVotingOpen(sched, now)).toBe(false);
      }),
      { numRuns: 300 },
    );
  });
});
