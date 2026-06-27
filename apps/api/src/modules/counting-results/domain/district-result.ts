/**
 * DistrictResult — entity holding the COUNCIL (สก.) tally for a single district
 * (US-014.1). Bangkok has 50 districts; one {@link DistrictResult} per district
 * per election carries the per-candidate council totals plus the district's
 * no-vote count.
 *
 * Identity: keyed by `(electionId, districtCode)` (data-model.md — unique). The
 * entity id is that composite key.
 *
 * Pure TypeScript — no framework / IO imports.
 */
import { Entity } from "../../../core/domain";

import { VoteCount } from "./value-objects/vote-count";

/** Fields needed to create / rehydrate a district (council) result. */
export interface DistrictResultInput {
  /** Election the result belongs to. */
  readonly electionId: string;
  /** District code (one of the 50 Bangkok districts). */
  readonly districtCode: string;
  /** Per-candidate council totals, keyed by opaque candidate id. */
  readonly councilCounts: ReadonlyMap<string, VoteCount>;
  /** Ballots that abstained from the council vote in this district. */
  readonly noVoteCouncil: VoteCount;
}

/** Builds the composite entity id `${electionId}:${districtCode}`. */
function districtResultId(electionId: string, districtCode: string): string {
  return `${electionId}:${districtCode}`;
}

/** Entity: the council tally for one district. */
export class DistrictResult extends Entity<string> {
  private readonly _electionId: string;
  private readonly _districtCode: string;
  private readonly _councilCounts: ReadonlyMap<string, VoteCount>;
  private readonly _noVoteCouncil: VoteCount;

  private constructor(input: DistrictResultInput) {
    super(districtResultId(input.electionId, input.districtCode));
    this._electionId = input.electionId;
    this._districtCode = input.districtCode;
    this._councilCounts = new Map(input.councilCounts);
    this._noVoteCouncil = input.noVoteCouncil;
  }

  /** Creates a new district result. */
  static create(input: DistrictResultInput): DistrictResult {
    return new DistrictResult(input);
  }

  /** Rehydrates a district result from persisted state. */
  static rehydrate(input: DistrictResultInput): DistrictResult {
    return new DistrictResult(input);
  }

  /** Election the result belongs to. */
  get electionId(): string {
    return this._electionId;
  }

  /** District code. */
  get districtCode(): string {
    return this._districtCode;
  }

  /** Per-candidate council totals (defensive copy). */
  get councilCounts(): ReadonlyMap<string, VoteCount> {
    return new Map(this._councilCounts);
  }

  /** Ballots that abstained from the council vote in this district. */
  get noVoteCouncil(): VoteCount {
    return this._noVoteCouncil;
  }

  /** Sum of all per-candidate council totals (excludes no-vote). */
  totalCouncilVotes(): VoteCount {
    let acc = VoteCount.zero();
    for (const count of this._councilCounts.values()) {
      acc = acc.add(count);
    }
    return acc;
  }
}
