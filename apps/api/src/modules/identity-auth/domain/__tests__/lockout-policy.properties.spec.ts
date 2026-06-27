import { describe, it, expect } from "vitest";
import fc from "fast-check";

import { LockoutPolicy, LOCKOUT_THRESHOLD, type LockoutState } from "../index";

/**
 * P-IA1 — Lockout monotonicity (correctness.md, validates US-006).
 *
 * For ANY sequence of OTP outcomes (true = correct, false = wrong) evaluated at
 * a fixed instant `now`:
 *   1. once the CUMULATIVE number of wrong attempts reaches the threshold (5),
 *      every following decision must report `locked`; and
 *   2. while locked, no further attempt is permitted until `lockedUntil` passes
 *      (the lock is monotonic — it never relaxes early).
 *
 * Deterministic: a Clock value (`now`) is supplied; the policy reads no system
 * time. 300 runs with shrinking (Test Configuration in correctness.md).
 */
describe("P-IA1: Lockout monotonicity", () => {
  it("locks at the cumulative threshold and never relaxes before lockedUntil", () => {
    const policy = new LockoutPolicy();

    fc.assert(
      fc.property(
        fc.array(fc.boolean(), { maxLength: 50 }), // true = correct, false = wrong
        fc.date({ min: new Date("2000-01-01T00:00:00.000Z"), max: new Date("2100-01-01T00:00:00.000Z") }),
        (results, now) => {
          let state: LockoutState = LockoutPolicy.initialState();
          let failures = 0;
          let everLocked = false;

          for (const ok of results) {
            const decision = policy.evaluate(state, ok, now);
            if (!ok) failures += 1;

            // (1) Reaching the cumulative threshold must force a lock.
            if (failures >= LOCKOUT_THRESHOLD) {
              expect(decision.locked).toBe(true);
            }

            // (2) Monotonicity: once locked, it stays locked and rejects attempts
            //     for this fixed `now`.
            if (decision.locked) {
              everLocked = true;
              expect(LockoutPolicy.canAttempt(decision, now)).toBe(false);
            }
            if (everLocked) {
              expect(decision.locked).toBe(true);
            }

            state = decision.nextState;
          }
        },
      ),
      { numRuns: 300 },
    );
  });

  it("a correct attempt never lowers the accumulated failure count", () => {
    const policy = new LockoutPolicy();

    fc.assert(
      fc.property(fc.array(fc.boolean(), { maxLength: 50 }), fc.date(), (results, now) => {
        let state: LockoutState = LockoutPolicy.initialState();
        let prev = 0;
        for (const ok of results) {
          const decision = policy.evaluate(state, ok, now);
          expect(decision.nextState.attemptCount.value).toBeGreaterThanOrEqual(prev);
          prev = decision.nextState.attemptCount.value;
          state = decision.nextState;
        }
      }),
      { numRuns: 300 },
    );
  });
});
