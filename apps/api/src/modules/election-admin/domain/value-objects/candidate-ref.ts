/**
 * CandidateRef — value object identifying a candidate's ballot position:
 * the ballot type, the district (for COUNCIL), and the candidate number.
 *
 * Encodes the core ballot invariant (data-model.md — Candidate business rules):
 *   - GOVERNOR → districtCode MUST be null (1 seat, all of Bangkok)
 *   - COUNCIL  → districtCode MUST be a non-empty string
 * and that the candidate number is a positive integer.
 *
 * The `(ballotType, districtCode)` pair is the scope within which candidate
 * numbers must be unique — see {@link CandidateRef.scopeKey} (enforced by the
 * Election aggregate). Immutable. Pure TypeScript — no framework / IO imports.
 */

import { ValueObject } from "../../../../core/domain";
import { Result, ok, err } from "../../../../core/domain";
import { ValidationError, AppError } from "../../../../core/domain";

import { BallotType } from "../ballot-type";

type CandidateRefProps = {
  readonly ballotType: BallotType;
  readonly districtCode: string | null;
  readonly number: number;
};

/** Immutable reference to a candidate's ballot position. */
export class CandidateRef extends ValueObject<CandidateRefProps> {
  private constructor(props: CandidateRefProps) {
    super(props);
  }

  /** The ballot type (GOVERNOR or COUNCIL). */
  get ballotType(): BallotType {
    return this.props.ballotType;
  }

  /** The district code (always null for GOVERNOR; required for COUNCIL). */
  get districtCode(): string | null {
    return this.props.districtCode;
  }

  /** The candidate's number on the ballot. */
  get number(): number {
    return this.props.number;
  }

  /**
   * Builds a {@link CandidateRef}, enforcing the GOVERNOR/COUNCIL district rule
   * and a positive integer number. Returns a {@link Result} rather than throwing.
   */
  static create(input: {
    ballotType: BallotType;
    districtCode?: string | null;
    number: number;
  }): Result<CandidateRef, AppError> {
    const { ballotType, number } = input;
    const districtCode = input.districtCode ?? null;

    if (!Number.isInteger(number) || number < 1) {
      return err(new ValidationError("CandidateRef.number must be a positive integer (≥ 1)"));
    }

    if (ballotType === BallotType.GOVERNOR) {
      if (districtCode !== null) {
        return err(new ValidationError("GOVERNOR candidates must not have a districtCode (1 seat, all of Bangkok)"));
      }
      return ok(new CandidateRef({ ballotType, districtCode: null, number }));
    }

    // COUNCIL
    if (typeof districtCode !== "string" || districtCode.trim().length === 0) {
      return err(new ValidationError("COUNCIL candidates require a non-empty districtCode"));
    }
    return ok(new CandidateRef({ ballotType, districtCode: districtCode.trim(), number }));
  }

  /**
   * The uniqueness scope key — candidate numbers must be unique within the same
   * `(ballotType, districtCode)` pair (data-model.md unique index).
   */
  scopeKey(): string {
    return `${this.props.ballotType}:${this.props.districtCode ?? "*"}`;
  }

  override toString(): string {
    return `${this.scopeKey()}#${this.props.number}`;
  }
}
