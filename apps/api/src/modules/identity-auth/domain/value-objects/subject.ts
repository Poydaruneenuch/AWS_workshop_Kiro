/**
 * Subject — value object wrapping the OIDC `sub` (stable subject identifier)
 * returned by the Digital ID provider (ThaiD / NDID) after identity verification.
 *
 * Identity reference only — never carries OTP codes or excess PII (PDPA).
 * Pure TypeScript — no framework / IO imports.
 */

import { ValueObject } from "../../../../core/domain";
import { Result, ok, err } from "../../../../core/domain";
import { ValidationError, AppError } from "../../../../core/domain";

type SubjectProps = {
  readonly value: string;
};

/** Immutable OIDC subject identifier. */
export class Subject extends ValueObject<SubjectProps> {
  private constructor(props: SubjectProps) {
    super(props);
  }

  /** The raw subject string (OIDC `sub`). */
  get value(): string {
    return this.props.value;
  }

  /**
   * Builds a {@link Subject}, validating that the identifier is a non-empty,
   * trimmed string. Returns a {@link Result} rather than throwing.
   */
  static create(value: string): Result<Subject, AppError> {
    if (typeof value !== "string" || value.trim().length === 0) {
      return err(new ValidationError("Subject must be a non-empty string"));
    }
    return ok(new Subject({ value: value.trim() }));
  }

  override toString(): string {
    return this.props.value;
  }
}
