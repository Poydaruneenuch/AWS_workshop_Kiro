/**
 * ResultsQueryPort (PROVIDED-for-downstream) — the public, identity-free results
 * read contract that counting-results PROVIDES to public-dashboard (US-014). It
 * returns the same {@link PublishedResultsView} the public `GET results`
 * endpoint serves: per-candidate totals, turnout, no-vote, and the
 * universal-verifiability references — never ballot content or voter identity.
 *
 * Implemented inside this application layer over the {@link TallyResultRepository}
 * (the implementation lands with the use cases / wiring); exported so
 * public-dashboard can depend on a stable interface.
 *
 * Pure TypeScript — no framework / IO imports.
 */
import type { PublishedResultsView } from "./results-view";

/** Public, identity-free results query PROVIDED to public-dashboard (US-014). */
export interface ResultsQueryPort {
  /**
   * Returns the published results for `electionId`, or `null` when the tally has
   * not been published yet (fail-closed — unpublished results are not found).
   */
  getPublishedResults(electionId: string): Promise<PublishedResultsView | null>;
}
