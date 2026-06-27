/**
 * PublicResultsView — the identity-free PUBLIC snapshot of an election's count
 * served by the public dashboard (US-022). It is a plain, serializable read
 * model (NOT a class): it is persisted as a JSON projection and emitted
 * verbatim over the public HTTP / SSE API, so its JSON form must contain ONLY
 * the public whitelist fields and never any PII / ballot content / identity.
 *
 * It is produced exclusively by {@link PublicResultsProjector.project}, which
 * enforces the whitelist. The structure mirrors the public fields of
 * counting-results' `PublishedResultsView`, plus a caller-supplied
 * `lastUpdatedAt` (the projection refresh time).
 *
 * Pure TypeScript — no framework / IO imports.
 */

/** One candidate's public total within a race (whitelisted fields only). */
export interface PublicCandidateView {
  /** Opaque candidate identifier. */
  readonly candidateId: string;
  /** Ballot number (present only when known on the source). */
  readonly number?: number;
  /** Display name (present only when known on the source). */
  readonly name?: string;
  /** The decrypted vote total for this candidate. */
  readonly count: number;
}

/** Citywide GOVERNOR (ผู้ว่าฯ) public result + turnout / no-vote. */
export interface PublicGovernorView {
  /** Per-candidate governor totals (same order as the source). */
  readonly candidates: readonly PublicCandidateView[];
  /** Ballots that abstained from the governor vote. */
  readonly noVote: number;
  /** Total ballots cast (turnout). */
  readonly turnout: number;
}

/** A single district's COUNCIL (สก.) public result. */
export interface PublicDistrictView {
  /** District code (one of the 50 Bangkok districts). */
  readonly districtCode: string;
  /** Per-candidate council totals for this district (source order). */
  readonly candidates: readonly PublicCandidateView[];
  /** Ballots that abstained from the council vote in this district. */
  readonly noVote: number;
}

/** Universal-verifiability reference exposed publicly (Merkle root only). */
export interface PublicVerificationView {
  /** Encrypted-vote log Merkle root the tally was computed over. */
  readonly merkleRoot: string;
}

/**
 * Identity-free public projection of a published election count (US-022).
 * Every key in its JSON form is a member of the public whitelist (P-PD2).
 */
export interface PublicResultsView {
  /** Election the results belong to. */
  readonly electionId: string;
  /** Citywide governor result. */
  readonly governor: PublicGovernorView;
  /** Per-district council results (one per district projected). */
  readonly districts: readonly PublicDistrictView[];
  /** Universal-verifiability references (Merkle root only). */
  readonly verification: PublicVerificationView;
  /** When the results were published (ISO-8601), from the source — if known. */
  readonly publishedAt?: string;
  /** When this projection was last refreshed (ISO-8601), from the caller. */
  readonly lastUpdatedAt: string;
}
