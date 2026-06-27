/**
 * VoteCount — a non-negative integer tally (per-candidate total, turnout, or
 * no-vote count). Decrypted totals are always non-negative integers; this value
 * object rejects negatives / non-integers so an invalid count can never enter a
 * {@link TallyResult} or {@link DistrictResult} (US-014.1).
 *
 * Immutable. Pure TypeScript — no framework / IO imports.
 */
import { ValueObject } from "../../../../core/domain";
import { Result, ok, err } from "../../../../core/domain";
import { ValidationError, AppError } from "../../../../core/domain";

type VoteCountProps = {
  readonly value: number;
};

/** Immutable non-negative integer vote count. */
export class VoteCount extends ValueObject<VoteCountProps> {
  private constructor(props: VoteCountProps) {
    super(props);
  }

  /** The non-negative integer count. */
  get value(): number {
    return this.props.value;
  }

  /**
   * Builds a {@link VoteCount}, validating it is a non-negative integer.
   * Returns a {@link Result} rather than throwing.
   */
  static create(value: number): Result<VoteCount, AppError> {
    if (!Number.isInteger(value) || value < 0) {
      return err(new ValidationError(`VoteCount must be a non-negative integer, got ${value}`));
    }
    return ok(new VoteCount({ value }));
  }

  /** A zero count (the additive identity). */
  static zero(): VoteCount {
    return new VoteCount({ value: 0 });
  }

  /** Returns a new {@link VoteCount} that is this count plus `other`. */
  add(other: VoteCount): VoteCount {
    return new VoteCount({ value: this.props.value + other.props.value });
  }

  override toString(): string {
    return String(this.props.value);
  }
}
