/**
 * CandidateOrderingPort — the small, OPTIONAL seam the
 * {@link VoteCryptoBallotConfirmationConsumer} consumes when running in MJ-3
 * INDICATOR-VECTOR mode (task 5.3). It returns the canonical, candidate-number
 * ordered candidate ids for a district: the citywide GOVERNOR candidates plus
 * that district's COUNCIL candidates.
 *
 * The indicator-vector encoder needs this ordering so the 0/1 ciphertext columns
 * it produces align EXACTLY with the per-candidate column order counting-results
 * derives from election-admin's candidate list (`tally-aggregation.ts`). At the
 * composition root (Phase 6) this port is backed by election-admin's
 * `ElectionConfigQueryPort` via {@link ElectionConfigCandidateOrdering}; the
 * consumer never imports another unit directly (Clean Architecture).
 *
 * Pure-contract seam — the adapter that implements it lives in infrastructure.
 */

/** Candidate ids for a district's ballots, in canonical (candidate-number) order. */
export interface DistrictCandidateOrdering {
  /** Citywide GOVERNOR candidate ids, in candidate-number order. */
  readonly governorCandidateIds: readonly string[];
  /** This district's COUNCIL candidate ids, in candidate-number order. */
  readonly councilCandidateIds: readonly string[];
}

/** Supplies the canonical per-district candidate ordering for indicator encoding. */
export interface CandidateOrderingPort {
  /**
   * Returns the ordered governor + council candidate ids for `districtCode`.
   * The ordering MUST match the one counting-results uses to interpret the
   * indicator-vector columns (candidate-number ascending).
   */
  getOrdering(districtCode: string): Promise<DistrictCandidateOrdering>;
}

/** Minimal candidate projection the ordering adapter reads (structural). */
export interface OrderingCandidateView {
  /** Opaque candidate identifier. */
  readonly candidateId: string;
  /** Ballot the candidate stands on. */
  readonly ballotType: "GOVERNOR" | "COUNCIL";
  /** District code (`null` for the citywide GOVERNOR race). */
  readonly districtCode: string | null;
  /** Candidate number on the ballot — the deterministic column order. */
  readonly number: number;
}

/** A read source of candidates per district (election-admin's config query fits). */
export interface OrderingCandidateSource {
  getCandidates(districtCode: string): Promise<readonly OrderingCandidateView[]>;
}

/**
 * Adapts a candidate source (election-admin's `ElectionConfigQueryPort` at the
 * composition root) into a {@link CandidateOrderingPort}: it filters by ballot
 * type and sorts each race by candidate `number` so the indicator-vector columns
 * line up with counting-results' canonical ordering.
 */
export class ElectionConfigCandidateOrdering implements CandidateOrderingPort {
  constructor(private readonly source: OrderingCandidateSource) {}

  async getOrdering(districtCode: string): Promise<DistrictCandidateOrdering> {
    const candidates = await this.source.getCandidates(districtCode);
    const byNumber = (a: OrderingCandidateView, b: OrderingCandidateView): number =>
      a.number - b.number;
    const governorCandidateIds = candidates
      .filter((c) => c.ballotType === "GOVERNOR")
      .slice()
      .sort(byNumber)
      .map((c) => c.candidateId);
    const councilCandidateIds = candidates
      .filter((c) => c.ballotType === "COUNCIL" && c.districtCode === districtCode)
      .slice()
      .sort(byNumber)
      .map((c) => c.candidateId);
    return { governorCandidateIds, councilCandidateIds };
  }
}
