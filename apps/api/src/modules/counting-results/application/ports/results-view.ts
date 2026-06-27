/**
 * Published-results view — the identity-free, public projection of an
 * election's count (US-014). Returned by {@link TallyResultRepository} and the
 * provided {@link ResultsQueryPort} (consumed by public-dashboard). It carries
 * NO ballot content and NO voter identity — only per-candidate totals, turnout,
 * no-vote, and the universal-verifiability references.
 *
 * `number` / `name` are optional: the persistence layer keeps per-candidate
 * totals keyed by opaque `candidateId`; the adapter MAY enrich them from
 * election-admin's candidate list. The application layer treats the view as an
 * opaque, serializable read model.
 *
 * Pure TypeScript — no framework / IO imports.
 */

/** One candidate's published total within a race. */
export interface ResultCandidateView {
  /** Opaque candidate identifier. */
  readonly candidateId: string;
  /** Ballot number (optional — enriched from election-admin). */
  readonly number?: number;
  /** Display name (optional — enriched from election-admin). */
  readonly name?: string;
  /** The decrypted vote total for this candidate. */
  readonly count: number;
}

/** The citywide GOVERNOR (ผู้ว่าฯ) result + turnout / no-vote. */
export interface GovernorResultView {
  /** Per-candidate governor totals. */
  readonly candidates: ResultCandidateView[];
  /** Ballots that abstained from the governor vote. */
  readonly noVote: number;
  /** Total ballots cast (turnout). */
  readonly turnout: number;
}

/** A single district's COUNCIL (สก.) result. */
export interface DistrictResultView {
  /** District code (one of the 50 Bangkok districts). */
  readonly districtCode: string;
  /** Per-candidate council totals for this district. */
  readonly candidates: ResultCandidateView[];
  /** Ballots that abstained from the council vote in this district. */
  readonly noVote: number;
}

/** Universal-verifiability references published with the results. */
export interface ResultsVerificationView {
  /** Encrypted-vote log Merkle root the tally was computed over. */
  readonly merkleRoot: string;
  /** Optional opaque pointer to the full transcript (DLEQ proofs, metadata). */
  readonly transcriptRef?: string;
}

/** Public, identity-free projection of a published election count (US-014). */
export interface PublishedResultsView {
  /** Election the results belong to. */
  readonly electionId: string;
  /** Citywide governor result. */
  readonly governor: GovernorResultView;
  /** Per-district council results (one per district tallied). */
  readonly districts: DistrictResultView[];
  /** Universal-verifiability references. */
  readonly verification: ResultsVerificationView;
  /** When the results were published (ISO-8601), if known. */
  readonly publishedAt?: string;
}
