/**
 * LockoutPolicy — pure domain service deciding account lockout from OTP outcomes.
 *
 * Rule (components.md / data-model.md): accumulated OTP failures reaching
 * THRESHOLD (5) lock the account for LOCK_DURATION (15 minutes, sliding). While
 * locked, every verification is rejected until `lockedUntil` passes — the lock
 * never relaxes early (monotonic, property P-IA1).
 *
 * Deterministic: the caller supplies `now` (a {@link Clock} value) instead of
 * the policy reading system time. Pure TypeScript — no framework / IO imports.
 */

import { AttemptCount } from "./value-objects/attempt-count";
import { LockState } from "./value-objects/lock-state";

/** Number of accumulated OTP failures that triggers a lockout. */
export const LOCKOUT_THRESHOLD = 5;

/** Lockout duration in milliseconds (15 minutes). */
export const LOCKOUT_DURATION_MS = 15 * 60 * 1000;

/** The accumulated lockout state threaded through {@link LockoutPolicy.evaluate}. */
export interface LockoutState {
  /** Accumulated failed-attempt counter. */
  readonly attemptCount: AttemptCount;
  /** Current lock status. */
  readonly lockState: LockState;
}

/** The outcome of evaluating a single OTP attempt. */
export interface LockoutDecision {
  /** Whether the account is locked after this attempt. */
  readonly locked: boolean;
  /** When the lock expires (present only when `locked` is true). */
  readonly lockedUntil?: Date;
  /** The state to thread into the next evaluation. */
  readonly nextState: LockoutState;
}

/**
 * Pure lockout decision logic.
 *
 * The class holds no mutable state — `evaluate` is a total function of its
 * inputs — so it is trivially property-testable (P-IA1).
 */
export class LockoutPolicy {
  /** The lockout threshold this policy enforces. */
  readonly threshold: number;
  /** The lock duration (ms) this policy applies. */
  readonly durationMs: number;

  constructor(threshold: number = LOCKOUT_THRESHOLD, durationMs: number = LOCKOUT_DURATION_MS) {
    this.threshold = threshold;
    this.durationMs = durationMs;
  }

  /** The initial (unlocked, zero-failure) lockout state. */
  static initialState(): LockoutState {
    return { attemptCount: AttemptCount.zero(), lockState: LockState.unlocked() };
  }

  /** Convenience instance accessor mirroring {@link LockoutPolicy.initialState}. */
  initialState(): LockoutState {
    return LockoutPolicy.initialState();
  }

  /**
   * Evaluates one OTP attempt.
   *
   * @param state - the accumulated lockout state.
   * @param attemptWasCorrect - whether the submitted OTP was correct.
   * @param now - the current instant (Clock value), used for lock expiry.
   */
  evaluate(state: LockoutState, attemptWasCorrect: boolean, now: Date): LockoutDecision {
    // While an active lock holds, reject every attempt and keep the lock as-is.
    // This guarantees monotonicity: the lock never relaxes before `lockedUntil`.
    if (state.lockState.isLocked(now)) {
      return {
        locked: true,
        ...(state.lockState.lockedUntil === null ? {} : { lockedUntil: state.lockState.lockedUntil }),
        nextState: state,
      };
    }

    // A correct attempt does not add a failure; the count is preserved (it never
    // resets) so cumulative failures still drive the threshold (P-IA1).
    const nextCount = attemptWasCorrect ? state.attemptCount : state.attemptCount.increment();

    if (nextCount.hasReached(this.threshold)) {
      const lockedUntil = new Date(now.getTime() + this.durationMs);
      return {
        locked: true,
        lockedUntil,
        nextState: { attemptCount: nextCount, lockState: LockState.lockedUntil(lockedUntil) },
      };
    }

    return {
      locked: false,
      nextState: { attemptCount: nextCount, lockState: LockState.unlocked() },
    };
  }

  /**
   * Whether a further attempt is permitted given a decision and the current
   * instant. Locked accounts permit no attempt until `lockedUntil` passes.
   */
  static canAttempt(decision: LockoutDecision, now: Date): boolean {
    if (!decision.locked) {
      return true;
    }
    if (decision.lockedUntil === undefined) {
      return false;
    }
    return now.getTime() >= decision.lockedUntil.getTime();
  }
}
