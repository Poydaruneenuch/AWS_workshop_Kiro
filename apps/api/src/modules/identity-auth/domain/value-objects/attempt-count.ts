/**
 * AttemptCount — value object counting OTP verification attempts (failures)
 * accumulated within a flow. Non-negative integer, immutable; `increment`
 * returns a new instance.
 *
 * Pure TypeScript — no framework / IO imports.
 */

import { ValueObject } from "../../../../core/domain";
import { Result, ok, err } from "../../../../core/domain";
import { ValidationError, AppError } from "../../../../core/domain";

type AttemptCountProps = {
  readonly value: number;
};

/** Immutable, non-negative attempt counter. */
export class AttemptCount extends ValueObject<AttemptCountProps> {
  private constructor(props: AttemptCountProps) {
    super(props);
  }

  /** The current count. */
  get value(): number {
    return this.props.value;
  }

  /** A zero attempt count (flow start). */
  static zero(): AttemptCount {
    return new AttemptCount({ value: 0 });
  }

  /**
   * Builds an {@link AttemptCount}, validating it is a non-negative integer.
   * Returns a {@link Result} rather than throwing.
   */
  static create(value: number): Result<AttemptCount, AppError> {
    if (!Number.isInteger(value) || value < 0) {
      return err(new ValidationError("AttemptCount must be a non-negative integer"));
    }
    return ok(new AttemptCount({ value }));
  }

  /** Returns a new {@link AttemptCount} increased by one. */
  increment(): AttemptCount {
    return new AttemptCount({ value: this.props.value + 1 });
  }

  /** Whether the count has reached the supplied threshold. */
  hasReached(threshold: number): boolean {
    return this.props.value >= threshold;
  }
}
