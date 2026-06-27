/**
 * OtpChallengeRef — value object referencing an OTP challenge issued by the
 * Digital ID provider. It is an opaque handle (the actual OTP code lives on the
 * provider side, never in our domain — PDPA / data-model.md).
 *
 * Pure TypeScript — no framework / IO imports.
 */

import { ValueObject } from "../../../../core/domain";
import { Result, ok, err } from "../../../../core/domain";
import { ValidationError, AppError } from "../../../../core/domain";

type OtpChallengeRefProps = {
  readonly value: string;
};

/** Immutable opaque reference to an OTP challenge. */
export class OtpChallengeRef extends ValueObject<OtpChallengeRefProps> {
  private constructor(props: OtpChallengeRefProps) {
    super(props);
  }

  /** The opaque challenge reference. */
  get value(): string {
    return this.props.value;
  }

  /**
   * Builds an {@link OtpChallengeRef}, validating it is a non-empty string.
   * Returns a {@link Result} rather than throwing.
   */
  static create(value: string): Result<OtpChallengeRef, AppError> {
    if (typeof value !== "string" || value.trim().length === 0) {
      return err(new ValidationError("OtpChallengeRef must be a non-empty string"));
    }
    return ok(new OtpChallengeRef({ value: value.trim() }));
  }

  override toString(): string {
    return this.props.value;
  }
}
