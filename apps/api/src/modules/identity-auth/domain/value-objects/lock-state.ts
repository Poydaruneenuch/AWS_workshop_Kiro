/**
 * LockState — value object capturing whether an account is locked and, if so,
 * until when (`lockedUntil`). A `null` `lockedUntil` means "not locked".
 *
 * Lock evaluation is relative to a supplied `now` (a {@link Clock} value passed
 * by the caller) so the domain stays deterministic and free of system-time IO.
 *
 * Pure TypeScript — no framework / IO imports.
 */

import { ValueObject } from "../../../../core/domain";

type LockStateProps = {
  /** Instant the lock expires; `null` when the account is not locked. */
  readonly lockedUntil: Date | null;
};

/** Immutable lock status with an optional expiry. */
export class LockState extends ValueObject<LockStateProps> {
  private constructor(props: LockStateProps) {
    super(props);
  }

  /** The unlocked state. */
  static unlocked(): LockState {
    return new LockState({ lockedUntil: null });
  }

  /** A locked state expiring at `lockedUntil`. */
  static lockedUntil(lockedUntil: Date): LockState {
    return new LockState({ lockedUntil: new Date(lockedUntil.getTime()) });
  }

  /** The lock expiry instant, or `null` when not locked. */
  get lockedUntil(): Date | null {
    return this.props.lockedUntil === null ? null : new Date(this.props.lockedUntil.getTime());
  }

  /** Whether the account is locked at the instant `now` (expiry is exclusive). */
  isLocked(now: Date): boolean {
    return this.props.lockedUntil !== null && now.getTime() < this.props.lockedUntil.getTime();
  }

  /**
   * Milliseconds remaining until the lock expires, relative to `now`.
   * Returns `0` when not locked or already expired (never negative).
   */
  remainingMs(now: Date): number {
    if (this.props.lockedUntil === null) {
      return 0;
    }
    return Math.max(0, this.props.lockedUntil.getTime() - now.getTime());
  }

  /** Whether a lock was ever set (regardless of whether it has expired). */
  wasEverLocked(): boolean {
    return this.props.lockedUntil !== null;
  }
}
