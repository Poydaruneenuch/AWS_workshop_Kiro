/**
 * SeatCount — value object for the number of seats contested.
 *
 * A positive integer (≥ 1). GOVERNOR ballots always have exactly one seat
 * (all of Bangkok); COUNCIL ballots have 1–3 seats per district. Immutable.
 *
 * Pure TypeScript — no framework / IO imports.
 */

import { ValueObject } from "../../../../core/domain";
import { Result, ok, err } from "../../../../core/domain";
import { ValidationError, AppError } from "../../../../core/domain";

type SeatCountProps = {
  readonly value: number;
};

/** Immutable, positive-integer seat count. */
export class SeatCount extends ValueObject<SeatCountProps> {
  private constructor(props: SeatCountProps) {
    super(props);
  }

  /** The number of seats. */
  get value(): number {
    return this.props.value;
  }

  /** The single-seat count used by GOVERNOR ballots (1 seat, all of Bangkok). */
  static single(): SeatCount {
    return new SeatCount({ value: 1 });
  }

  /**
   * Builds a {@link SeatCount}, validating it is a positive integer.
   * Returns a {@link Result} rather than throwing.
   */
  static create(value: number): Result<SeatCount, AppError> {
    if (!Number.isInteger(value) || value < 1) {
      return err(new ValidationError("SeatCount must be a positive integer (≥ 1)"));
    }
    return ok(new SeatCount({ value }));
  }
}
