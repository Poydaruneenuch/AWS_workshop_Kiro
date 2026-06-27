/**
 * RegistrationWindow — value object for an election's online-registration
 * window: `[opensAt, closesAt)`.
 *
 * Invariant: `opensAt < closesAt`. Membership is HALF-OPEN — `isOpen(now)` is
 * true iff `opensAt ≤ now < closesAt` (open boundary inclusive, close boundary
 * exclusive). This is the precise condition property P-VR3 pins down.
 *
 * Deterministic: callers pass a `now` value (a Clock value) rather than the VO
 * reading system time. Immutable. Pure TypeScript — no framework / IO imports.
 */

import { ValueObject } from "../../../../core/domain";
import { Result, ok, err } from "../../../../core/domain";
import { ValidationError, AppError } from "../../../../core/domain";

type RegistrationWindowProps = {
  readonly opensAt: Date;
  readonly closesAt: Date;
};

/** Immutable half-open registration window `[opensAt, closesAt)`. */
export class RegistrationWindow extends ValueObject<RegistrationWindowProps> {
  private constructor(props: RegistrationWindowProps) {
    super(props);
  }

  /** Instant the window opens (inclusive). */
  get opensAt(): Date {
    return new Date(this.props.opensAt.getTime());
  }

  /** Instant the window closes (exclusive). */
  get closesAt(): Date {
    return new Date(this.props.closesAt.getTime());
  }

  /**
   * Builds a {@link RegistrationWindow}, validating both bounds are valid dates
   * and `opensAt < closesAt`. Returns a {@link Result} rather than throwing.
   */
  static create(opensAt: Date, closesAt: Date): Result<RegistrationWindow, AppError> {
    if (!RegistrationWindow.isValidDate(opensAt) || !RegistrationWindow.isValidDate(closesAt)) {
      return err(new ValidationError("RegistrationWindow requires valid opensAt and closesAt dates"));
    }
    if (opensAt.getTime() >= closesAt.getTime()) {
      return err(new ValidationError("RegistrationWindow requires opensAt < closesAt"));
    }
    return ok(
      new RegistrationWindow({
        opensAt: new Date(opensAt.getTime()),
        closesAt: new Date(closesAt.getTime()),
      }),
    );
  }

  /** Whether `now` lies in `[opensAt, closesAt)` — open inclusive, close exclusive. */
  isOpen(now: Date): boolean {
    const t = now.getTime();
    return t >= this.props.opensAt.getTime() && t < this.props.closesAt.getTime();
  }

  private static isValidDate(value: Date): boolean {
    return value instanceof Date && !Number.isNaN(value.getTime());
  }
}
