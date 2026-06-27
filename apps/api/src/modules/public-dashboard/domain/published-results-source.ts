/**
 * PublishedResultsSource — the INPUT shape the {@link PublicResultsProjector}
 * projects from. It is structurally compatible with counting-results'
 * `PublishedResultsView` (the read model the Wave-2 `ResultsQuerySourcePort`
 * binding will supply), so the binding can pass that view straight in without a
 * translation step.
 *
 * public-dashboard is the innermost (domain) layer of a SEPARATE module, so it
 * MUST NOT import counting-results' application port (Clean Architecture import
 * boundary). Instead it re-declares the structural contract here. The source is
 * treated as an OPAQUE, possibly-untrusted read model: it MAY carry extra
 * fields (forward-compat, or accidental identity / ballot content); the
 * projector copies ONLY the public whitelist and never trusts the rest.
 *
 * Pure TypeScript — no framework / IO imports.
 */

/**
 * One candidate's published total within a race, as it arrives on the source.
 * Mirrors counting-results `ResultCandidateView`.
 */
export interface SourceCandidateResult {
  /** Opaque candidate identifier. */
  readonly candidateId: string;
  /** Ballot number (optional — enriched from election-admin). */
  readonly number?: number;
  /** Display name (optional — enriched from election-admin). */
  readonly name?: string;
  /** The decrypted vote total for this candidate. */
  readonly count: number;
  /**
   * Index signature: the source MAY carry extra/unknown fields (forward-compat
   * or stray identity / ballot content). The projector never copies them.
   */
  readonly [extra: string]: unknown;
}

/**
 * Citywide GOVERNOR (ผู้ว่าฯ) result + turnout / no-vote on the source.
 * Mirrors counting-results `GovernorResultView`.
 */
export interface SourceGovernorResult {
  /** Per-candidate governor totals. */
  readonly candidates: readonly SourceCandidateResult[];
  /** Ballots that abstained from the governor vote. */
  readonly noVote: number;
  /** Total ballots cast (turnout). */
  readonly turnout: number;
  readonly [extra: string]: unknown;
}

/**
 * A single district's COUNCIL (สก.) result on the source.
 * Mirrors counting-results `DistrictResultView`.
 */
export interface SourceDistrictResult {
  /** District code (one of the 50 Bangkok districts). */
  readonly districtCode: string;
  /** Per-candidate council totals for this district. */
  readonly candidates: readonly SourceCandidateResult[];
  /** Ballots that abstained from the council vote in this district. */
  readonly noVote: number;
  readonly [extra: string]: unknown;
}

/**
 * Universal-verifiability references on the source.
 * Mirrors counting-results `ResultsVerificationView`.
 */
export interface SourceVerification {
  /** Encrypted-vote log Merkle root the tally was computed over. */
  readonly merkleRoot: string;
  /** Optional opaque pointer to the full transcript (NOT projected). */
  readonly transcriptRef?: string;
  readonly [extra: string]: unknown;
}

/**
 * The source published-results read model. Structurally compatible with
 * counting-results `PublishedResultsView`. May carry extra fields beyond this
 * contract — the projector ignores everything outside the public whitelist.
 */
export interface PublishedResultsSource {
  /** Election the results belong to. */
  readonly electionId: string;
  /** Citywide governor result. */
  readonly governor: SourceGovernorResult;
  /** Per-district council results (one per district tallied). */
  readonly districts: readonly SourceDistrictResult[];
  /** Universal-verifiability references. */
  readonly verification: SourceVerification;
  /** When the results were published (ISO-8601), if known. */
  readonly publishedAt?: string;
  readonly [extra: string]: unknown;
}
