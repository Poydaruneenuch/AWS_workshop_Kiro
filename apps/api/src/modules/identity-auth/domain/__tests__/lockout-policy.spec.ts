import { describe, it, expect } from "vitest";

import {
  LockoutPolicy,
  LOCKOUT_THRESHOLD,
  LOCKOUT_DURATION_MS,
  type LockoutState,
} from "../index";

const NOW = new Date("2026-06-25T10:00:00.000Z");

function feed(policy: LockoutPolicy, outcomes: boolean[], now: Date): { state: LockoutState; lockedAt: number } {
  let state = LockoutPolicy.initialState();
  let lockedAt = -1;
  outcomes.forEach((ok, i) => {
    const decision = policy.evaluate(state, ok, now);
    if (decision.locked && lockedAt === -1) lockedAt = i;
    state = decision.nextState;
  });
  return { state, lockedAt };
}

describe("LockoutPolicy — defaults", () => {
  it("uses threshold 5 and 15-minute duration", () => {
    expect(LOCKOUT_THRESHOLD).toBe(5);
    expect(LOCKOUT_DURATION_MS).toBe(15 * 60 * 1000);
    const policy = new LockoutPolicy();
    expect(policy.threshold).toBe(5);
    expect(policy.durationMs).toBe(15 * 60 * 1000);
  });

  it("initial state is unlocked with zero attempts", () => {
    const state = LockoutPolicy.initialState();
    expect(state.attemptCount.value).toBe(0);
    expect(state.lockState.isLocked(NOW)).toBe(false);
  });
});

describe("LockoutPolicy — evaluate", () => {
  it("does not lock before the threshold", () => {
    const policy = new LockoutPolicy();
    const { state, lockedAt } = feed(policy, [false, false, false, false], NOW);
    expect(lockedAt).toBe(-1);
    expect(state.attemptCount.value).toBe(4);
    expect(state.lockState.isLocked(NOW)).toBe(false);
  });

  it("locks exactly on the 5th cumulative failure for 15 minutes", () => {
    const policy = new LockoutPolicy();
    const { state, lockedAt } = feed(policy, [false, false, false, false, false], NOW);
    expect(lockedAt).toBe(4);
    expect(state.lockState.isLocked(NOW)).toBe(true);
    const expectedUntil = new Date(NOW.getTime() + LOCKOUT_DURATION_MS);
    expect(state.lockState.lockedUntil?.toISOString()).toBe(expectedUntil.toISOString());
  });

  it("counts cumulative (not consecutive) failures — successes do not reset", () => {
    const policy = new LockoutPolicy();
    // 4 failures, 1 success, 1 failure => 5 cumulative failures => locked.
    const { lockedAt } = feed(policy, [false, false, false, false, true, false], NOW);
    expect(lockedAt).toBe(5);
  });

  it("a correct attempt does not increment the failure counter", () => {
    const policy = new LockoutPolicy();
    const decision = policy.evaluate(LockoutPolicy.initialState(), true, NOW);
    expect(decision.locked).toBe(false);
    expect(decision.nextState.attemptCount.value).toBe(0);
  });

  it("once locked, every subsequent attempt is rejected within the window", () => {
    const policy = new LockoutPolicy();
    let state = LockoutPolicy.initialState();
    for (let i = 0; i < LOCKOUT_THRESHOLD; i++) {
      state = policy.evaluate(state, false, NOW).nextState;
    }
    // Even a correct attempt stays locked while the window holds.
    const decision = policy.evaluate(state, true, NOW);
    expect(decision.locked).toBe(true);
    expect(LockoutPolicy.canAttempt(decision, NOW)).toBe(false);
  });

  it("allows attempts again once the lock window has elapsed", () => {
    const policy = new LockoutPolicy();
    let state = LockoutPolicy.initialState();
    for (let i = 0; i < LOCKOUT_THRESHOLD; i++) {
      state = policy.evaluate(state, false, NOW).nextState;
    }
    const afterExpiry = new Date(NOW.getTime() + LOCKOUT_DURATION_MS + 1);
    const decision = policy.evaluate(state, false, afterExpiry);
    // Lock had expired, so this attempt is evaluated fresh (re-locks since count high).
    expect(LockoutPolicy.canAttempt({ locked: false, nextState: state }, afterExpiry)).toBe(true);
    // The new decision uses the new `now` for its window.
    expect(decision.lockedUntil?.getTime()).toBe(afterExpiry.getTime() + LOCKOUT_DURATION_MS);
  });
});

describe("LockoutPolicy.canAttempt", () => {
  it("permits attempts when not locked", () => {
    expect(LockoutPolicy.canAttempt({ locked: false, nextState: LockoutPolicy.initialState() }, NOW)).toBe(true);
  });

  it("denies attempts while locked and within the window", () => {
    const lockedUntil = new Date(NOW.getTime() + 1000);
    expect(LockoutPolicy.canAttempt({ locked: true, lockedUntil, nextState: LockoutPolicy.initialState() }, NOW)).toBe(
      false,
    );
  });

  it("permits attempts once the window has passed", () => {
    const lockedUntil = new Date(NOW.getTime() - 1);
    expect(LockoutPolicy.canAttempt({ locked: true, lockedUntil, nextState: LockoutPolicy.initialState() }, NOW)).toBe(
      true,
    );
  });
});
