import { describe, it, expect } from "vitest";
import fc from "fast-check";

import { PollSchedule, PollScheduleState, type PollScheduleSnapshot } from "../index";

/**
 * P-EA2 — Schedule extension monotonicity (correctness.md, validates US-021).
 *
 * `extend(newCloseAt)` succeeds iff `newCloseAt` is strictly later than the
 * current close instant; on success the close instant always moves forward
 * (it can never shrink). Any non-forward target is rejected.
 *
 * The arbitrary draws non-terminal states (SCHEDULED / OPEN / PAUSED) so the
 * monotonic rule is the sole determinant; the CLOSED-poll rejection is covered
 * by the example suite (poll-schedule.spec.ts). Deterministic: an explicit
 * `now` Clock value is injected. 300 runs with shrinking.
 */

const MIN = new Date("2000-01-01T00:00:00.000Z").getTime();
const MAX = new Date("2100-01-01T00:00:00.000Z").getTime();

/** Arbitrary non-terminal schedule snapshot with a valid `openAt < closeAt`. */
const extendableScheduleArb: fc.Arbitrary<PollScheduleSnapshot> = fc
  .record({
    openMs: fc.integer({ min: MIN, max: MAX - 1 }),
    durationMs: fc.integer({ min: 1, max: 180 * 24 * 60 * 60 * 1000 }),
    state: fc.constantFrom(PollScheduleState.SCHEDULED, PollScheduleState.OPEN, PollScheduleState.PAUSED),
  })
  .map(({ openMs, durationMs, state }) => ({
    openAt: new Date(openMs),
    closeAt: new Date(Math.min(openMs + durationMs, MAX)),
    state,
  }));

describe("P-EA2: Schedule extension monotonicity", () => {
  it("succeeds iff newCloseAt is strictly later, and only moves the close forward", () => {
    const now = new Date("2026-06-25T12:00:00.000Z");
    fc.assert(
      fc.property(
        extendableScheduleArb,
        fc.date({ min: new Date(MIN), max: new Date(MAX) }),
        (sched, newCloseAt) => {
          const result = PollSchedule.from(sched).extend(newCloseAt, now);
          if (newCloseAt.getTime() > sched.closeAt.getTime()) {
            expect(result.isOk()).toBe(true);
            expect(result.unwrap().closeAt.getTime()).toBeGreaterThan(sched.closeAt.getTime());
            expect(result.unwrap().closeAt.getTime()).toBe(newCloseAt.getTime());
          } else {
            expect(result.isErr()).toBe(true); // time can never shrink (or stay equal)
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it("repeated extends are strictly increasing (never regress)", () => {
    const now = new Date("2026-06-25T12:00:00.000Z");
    fc.assert(
      fc.property(
        extendableScheduleArb,
        fc.array(fc.integer({ min: -10_000, max: 10_000 }), { maxLength: 30 }),
        (sched, deltas) => {
          const schedule = PollSchedule.from(sched);
          let current = schedule.closeAt.getTime();
          for (const delta of deltas) {
            const target = new Date(current + delta);
            const result = schedule.extend(target, now);
            if (delta > 0) {
              expect(result.isOk()).toBe(true);
              expect(schedule.closeAt.getTime()).toBe(target.getTime());
              current = schedule.closeAt.getTime();
            } else {
              expect(result.isErr()).toBe(true);
              expect(schedule.closeAt.getTime()).toBe(current); // unchanged on rejection
            }
          }
        },
      ),
      { numRuns: 300 },
    );
  });
});
