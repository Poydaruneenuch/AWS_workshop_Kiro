/**
 * ResultsQuerySourcePort (CONSUMED) — the upstream, identity-free published-
 * results read contract public-dashboard depends on (US-022.3). It is the
 * structural mirror of counting-results' provided `ResultsQueryPort`: a Wave-3/4
 * infrastructure binding (`CountingResultsQueryBinding`) implements it by
 * wrapping counting-results `RESULTS_QUERY_PORT` and passing its
 * `PublishedResultsView` straight through as the structurally-compatible
 * {@link PublishedResultsSource}.
 *
 * Returning `null` means the tally has NOT been published yet — public-dashboard
 * treats unpublished results as "not available" and fails closed (D3-8); it
 * never fabricates a projection.
 *
 * Pure TypeScript — no framework / IO imports.
 */
import type { PublishedResultsSource } from "../../domain";

/** Upstream published-results source CONSUMED from counting-results (US-022.3). */
export interface ResultsQuerySourcePort {
  /**
   * Returns the published-results source for `electionId`, or `null` when the
   * tally has not been published yet (fail-closed — unpublished = not found).
   */
  getPublishedResults(electionId: string): Promise<PublishedResultsSource | null>;
}
