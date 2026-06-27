/**
 * CandidateRef — value object referencing a single candidate the voter picks on
 * a ballot. It carries an opaque `candidateId` only — the ballot-voting domain
 * never needs the candidate's name or number to enforce selection rules, and
 * keeping it opaque keeps ballot content minimal (secrecy, P-BV3).
 *
 * Immutable. Pure TypeScript — no framework / IO imports.
 */

import { ValueObject } from "../../../../core/domain";
import { Result, ok, err } from "../../../../core/domain";
import { ValidationError, AppError } from "../../../../core/domain";

type CandidateRefProps = {
  readonly candidateId: string;
};

/** Immutable reference to a picked candidate (opaque id). */
export class CandidateRef extends ValueObject<CandidateRefProps> {
  private constructor(props: CandidateRefProps) {
    super(props);
  }

  /** The opaque candidate identifier. */
  get candidateId(): string {
    return this.props.candidateId;
  }

  /**
   * Builds a {@link CandidateRef}, validating it is a non-empty string.
   * Returns a {@link Result} rather than throwing.
   */
  static create(candidateId: string): Result<CandidateRef, AppError> {
    if (typeof candidateId !== "string" || candidateId.trim().length === 0) {
      return err(new ValidationError("CandidateRef.candidateId must be a non-empty string"));
    }
    return ok(new CandidateRef({ candidateId: candidateId.trim() }));
  }

  override toString(): string {
    return this.props.candidateId;
  }
}
