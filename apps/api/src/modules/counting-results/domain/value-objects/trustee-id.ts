/**
 * TrusteeId — opaque identifier of a key-share trustee (one of the `n` parties
 * that hold a Shamir share of the election secret key). Carried by a
 * {@link KeyShareSubmission}; the `(electionId, trusteeId)` pair is the
 * idempotency key for a submission (data-model.md — unique).
 *
 * Immutable. Pure TypeScript — no framework / IO imports.
 */
import { ValueObject } from "../../../../core/domain";
import { Result, ok, err } from "../../../../core/domain";
import { ValidationError, AppError } from "../../../../core/domain";

type TrusteeIdProps = {
  readonly value: string;
};

/** Immutable, opaque trustee identifier. */
export class TrusteeId extends ValueObject<TrusteeIdProps> {
  private constructor(props: TrusteeIdProps) {
    super(props);
  }

  /** The opaque trustee identifier string. */
  get value(): string {
    return this.props.value;
  }

  /**
   * Builds a {@link TrusteeId}, validating it is a non-empty string.
   * Returns a {@link Result} rather than throwing.
   */
  static create(value: string): Result<TrusteeId, AppError> {
    if (typeof value !== "string" || value.trim().length === 0) {
      return err(new ValidationError("TrusteeId must be a non-empty string"));
    }
    return ok(new TrusteeId({ value: value.trim() }));
  }

  override toString(): string {
    return this.props.value;
  }
}
