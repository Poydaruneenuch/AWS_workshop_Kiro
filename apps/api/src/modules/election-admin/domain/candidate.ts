/**
 * Candidate — entity within the {@link Election} aggregate.
 *
 * Holds the ballot position ({@link CandidateRef}, which encodes the
 * GOVERNOR/COUNCIL district invariant) plus descriptive fields. Identity is the
 * candidate id; equality is identity-based (foundation {@link Entity}).
 *
 * Pure TypeScript — no framework / IO imports.
 */

import { Entity } from "../../../core/domain";
import { Result, ok, err } from "../../../core/domain";
import { ValidationError, AppError } from "../../../core/domain";

import { BallotType } from "./ballot-type";
import { CandidateRef } from "./value-objects/candidate-ref";

/** Descriptive properties of a candidate (beyond the ballot position). */
export interface CandidateProfile {
  /** Candidate display name. */
  readonly name: string;
  /** Party affiliation, if any. */
  readonly party?: string | null;
  /** Photo URL, if any. */
  readonly photoUrl?: string | null;
}

/** A candidate standing on a ballot within an election. */
export class Candidate extends Entity<string> {
  private readonly _ref: CandidateRef;
  private readonly _name: string;
  private readonly _party: string | null;
  private readonly _photoUrl: string | null;

  private constructor(id: string, ref: CandidateRef, profile: Required<CandidateProfile>) {
    super(id);
    this._ref = ref;
    this._name = profile.name;
    this._party = profile.party;
    this._photoUrl = profile.photoUrl;
  }

  /** The ballot position (ballotType, districtCode, number). */
  get ref(): CandidateRef {
    return this._ref;
  }

  /** Candidate display name. */
  get name(): string {
    return this._name;
  }

  /** Party affiliation, or null. */
  get party(): string | null {
    return this._party;
  }

  /** Photo URL, or null. */
  get photoUrl(): string | null {
    return this._photoUrl;
  }

  /** The ballot type this candidate competes on. */
  get ballotType(): BallotType {
    return this._ref.ballotType;
  }

  /** The district code (null for GOVERNOR). */
  get districtCode(): string | null {
    return this._ref.districtCode;
  }

  /** The candidate's number on the ballot. */
  get number(): number {
    return this._ref.number;
  }

  /**
   * Builds a {@link Candidate}, validating id and a non-empty name. The ballot
   * invariant is enforced upstream by {@link CandidateRef}. Returns a
   * {@link Result} rather than throwing.
   */
  static create(id: string, ref: CandidateRef, profile: CandidateProfile): Result<Candidate, AppError> {
    if (typeof id !== "string" || id.trim().length === 0) {
      return err(new ValidationError("Candidate id must be a non-empty string"));
    }
    if (typeof profile.name !== "string" || profile.name.trim().length === 0) {
      return err(new ValidationError("Candidate name must be a non-empty string"));
    }
    return ok(
      new Candidate(id.trim(), ref, {
        name: profile.name.trim(),
        party: profile.party ?? null,
        photoUrl: profile.photoUrl ?? null,
      }),
    );
  }
}
