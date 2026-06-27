/**
 * CountingResultsQueryBinding — implements public-dashboard's CONSUMED
 * {@link ResultsQuerySourcePort} by delegating to counting-results' PROVIDED
 * `ResultsQueryPort` (the `RESULTS_QUERY_PORT` provider). It is the cross-unit
 * seam that lets public-dashboard pull the published, identity-free results
 * (US-022.3) without crossing counting-results' DB boundary.
 *
 * SHAPE COMPATIBILITY: counting-results' `PublishedResultsView` is structurally
 * identical to public-dashboard's domain {@link PublishedResultsSource} (both
 * identity-free: governor + districts[] + turnout + noVote + merkleRoot +
 * publishedAt?). The binding passes the upstream view straight through as the
 * structurally-compatible source, taking a defensive copy so a later mutation of
 * the upstream object can never leak into the projection input. A `null`
 * (results not published yet) is passed through unchanged — public-dashboard
 * fails closed and never fabricates a projection (D3-8).
 *
 * DECOUPLING (Clean Architecture): this binding NEVER imports counting-results'
 * module / use-case class. The upstream port is consumed through a minimal local
 * structural seam ({@link UpstreamResultsQueryPort}) — counting-results'
 * `ResultsQueryPort` satisfies it exactly — and the concrete instance is
 * injected at the composition root (Phase 5). Mirrors how counting-results'
 * own bindings wrapped vote-crypto through a local invoker interface.
 *
 * Outbound/composition adapter — framework imports are allowed here; it depends
 * only on the abstract contracts.
 */
import type { ResultsQuerySourcePort } from "../../application";
import type {
  PublishedResultsSource,
  SourceCandidateResult,
  SourceDistrictResult,
} from "../../domain";

/** One candidate's published total on the upstream view (counting-results). */
export interface UpstreamCandidate {
  readonly candidateId: string;
  readonly number?: number;
  readonly name?: string;
  readonly count: number;
}

/** Upstream citywide governor result + turnout / no-vote. */
export interface UpstreamGovernor {
  readonly candidates: readonly UpstreamCandidate[];
  readonly noVote: number;
  readonly turnout: number;
}

/** Upstream per-district council result. */
export interface UpstreamDistrict {
  readonly districtCode: string;
  readonly candidates: readonly UpstreamCandidate[];
  readonly noVote: number;
}

/** Upstream universal-verifiability references. */
export interface UpstreamVerification {
  readonly merkleRoot: string;
  readonly transcriptRef?: string;
}

/**
 * Structural mirror of counting-results' provided `PublishedResultsView` — the
 * identity-free published-results read model. Re-declared locally so the binding
 * never imports counting-results' module (Clean Architecture import boundary).
 */
export interface UpstreamPublishedResultsView {
  readonly electionId: string;
  readonly governor: UpstreamGovernor;
  readonly districts: readonly UpstreamDistrict[];
  readonly verification: UpstreamVerification;
  readonly publishedAt?: string;
}

/**
 * Minimal seam the binding drives — counting-results' provided `ResultsQueryPort`
 * satisfies it exactly. Kept as an interface so the binding never imports the
 * concrete provider (Clean Architecture) and stays unit-testable with a fake.
 */
export interface UpstreamResultsQueryPort {
  getPublishedResults(electionId: string): Promise<UpstreamPublishedResultsView | null>;
}

/** Defensive copy of one candidate (drops any unknown upstream fields). */
function copyCandidate(candidate: UpstreamCandidate): SourceCandidateResult {
  return {
    candidateId: candidate.candidateId,
    ...(candidate.number === undefined ? {} : { number: candidate.number }),
    ...(candidate.name === undefined ? {} : { name: candidate.name }),
    count: candidate.count,
  };
}

/** Defensive copy of one district result. */
function copyDistrict(district: UpstreamDistrict): SourceDistrictResult {
  return {
    districtCode: district.districtCode,
    candidates: district.candidates.map(copyCandidate),
    noVote: district.noVote,
  };
}

/** public-dashboard `ResultsQuerySourcePort` backed by counting-results' query. */
export class CountingResultsQueryBinding implements ResultsQuerySourcePort {
  constructor(private readonly upstream: UpstreamResultsQueryPort) {}

  /**
   * Returns the published-results source for `electionId`, or `null` when the
   * tally has not been published yet (fail-closed — unpublished = not found).
   * The upstream view is returned as the structurally-compatible
   * {@link PublishedResultsSource} via a defensive copy.
   */
  async getPublishedResults(electionId: string): Promise<PublishedResultsSource | null> {
    const view = await this.upstream.getPublishedResults(electionId);
    if (view === null) {
      return null;
    }
    return {
      electionId: view.electionId,
      governor: {
        candidates: view.governor.candidates.map(copyCandidate),
        noVote: view.governor.noVote,
        turnout: view.governor.turnout,
      },
      districts: view.districts.map(copyDistrict),
      verification: {
        merkleRoot: view.verification.merkleRoot,
        ...(view.verification.transcriptRef === undefined
          ? {}
          : { transcriptRef: view.verification.transcriptRef }),
      },
      ...(view.publishedAt === undefined ? {} : { publishedAt: view.publishedAt }),
    };
  }
}
