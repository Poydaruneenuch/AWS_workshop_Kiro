/**
 * PublicResultsProjector — pure domain service that projects a
 * {@link PublishedResultsSource} into a {@link PublicResultsView} (US-022).
 *
 * It is the single enforcement point for the "public publication" business
 * rule: the projection is an EXPLICIT, identity-free WHITELIST. The projector
 * reads ONLY the known public fields and constructs a brand-new output object —
 * it never spreads the source, so any PII / ballot content / identity / token
 * field present on the input (e.g. `voterId`, `nationalId`, `voteToken`,
 * `trackingId`, `choices`, `ciphertext`) can never reach the output (P-PD2).
 *
 * `publishedAt` comes from the source; `lastUpdatedAt` is supplied by the
 * caller (the projection refresh time, D3-8).
 *
 * Pure TypeScript — no framework / IO imports.
 */
import type {
  PublishedResultsSource,
  SourceCandidateResult,
  SourceDistrictResult,
} from "../published-results-source";
import type {
  PublicCandidateView,
  PublicDistrictView,
  PublicResultsView,
} from "../public-results-view";

/** Options for a projection — caller-supplied projection metadata. */
export interface ProjectResultsOptions {
  /** Projection refresh time (ISO-8601). Becomes `view.lastUpdatedAt`. */
  readonly lastUpdatedAt: string;
}

/**
 * The complete set of property keys allowed to appear ANYWHERE in a projected
 * {@link PublicResultsView}'s JSON form — structural container keys plus the
 * public leaf fields. P-PD2 asserts every output key is a member of this set.
 * Exported so tests and the (Wave-2) export use case share one source of truth.
 */
export const PUBLIC_WHITELIST: readonly string[] = [
  // structural containers
  "electionId",
  "governor",
  "districts",
  "verification",
  "candidates",
  // public leaf fields
  "candidateId",
  "number",
  "name",
  "count",
  "noVote",
  "turnout",
  "districtCode",
  "merkleRoot",
  "publishedAt",
  "lastUpdatedAt",
] as const;

/** Identity / PII / ballot-content field names that must NEVER be projected. */
export const BANNED_FIELDS: readonly string[] = [
  "voterId",
  "nationalId",
  "voteToken",
  "trackingId",
  "choices",
  "ciphertext",
] as const;

/** Projects one source candidate into the whitelisted public candidate view. */
function projectCandidate(source: SourceCandidateResult): PublicCandidateView {
  const candidate: { -readonly [K in keyof PublicCandidateView]: PublicCandidateView[K] } = {
    candidateId: source.candidateId,
    count: source.count,
  };
  // Optional public fields: include ONLY when present on the source so the
  // output stays minimal (and never carries `undefined` keys).
  if (source.number !== undefined) {
    candidate.number = source.number;
  }
  if (source.name !== undefined) {
    candidate.name = source.name;
  }
  return candidate;
}

/** Projects one source district into the whitelisted public district view. */
function projectDistrict(source: SourceDistrictResult): PublicDistrictView {
  return {
    districtCode: source.districtCode,
    candidates: source.candidates.map(projectCandidate),
    noVote: source.noVote,
  };
}

/** Pure projection of a published-results source into the public view. */
export const PublicResultsProjector = {
  /**
   * Projects `source` into an identity-free {@link PublicResultsView}.
   *
   * Copies ONLY the public whitelist — per-candidate governor and council
   * totals (in source order), each district (`districtCode` + council
   * candidates + `noVote`), turnout, governor no-vote, and the verification
   * Merkle root — plus `source.publishedAt` (when known) and the caller's
   * `opts.lastUpdatedAt`. No source field outside the whitelist is ever copied.
   */
  project(source: PublishedResultsSource, opts: ProjectResultsOptions): PublicResultsView {
    const view: { -readonly [K in keyof PublicResultsView]: PublicResultsView[K] } = {
      electionId: source.electionId,
      governor: {
        candidates: source.governor.candidates.map(projectCandidate),
        noVote: source.governor.noVote,
        turnout: source.governor.turnout,
      },
      districts: source.districts.map(projectDistrict),
      verification: {
        merkleRoot: source.verification.merkleRoot,
      },
      lastUpdatedAt: opts.lastUpdatedAt,
    };
    // publishedAt comes from the source — include only when known.
    if (source.publishedAt !== undefined) {
      view.publishedAt = source.publishedAt;
    }
    return view;
  },
} as const;
