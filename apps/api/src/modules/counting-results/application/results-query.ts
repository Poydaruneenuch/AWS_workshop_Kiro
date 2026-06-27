/**
 * TallyResultsQuery — the application-layer implementation of the
 * provided-for-downstream {@link ResultsQueryPort} (US-014). It backs the public
 * results query public-dashboard consumes by delegating to
 * {@link TallyResultRepository.findPublishedResults}: published results are
 * returned, an unpublished election yields `null` (fail-closed — unpublished
 * results are not found).
 *
 * The port doc states the implementation lives in the application layer (the
 * composition root binds it to public-dashboard's token in Wave 5/6). It carries
 * NO ballot content and NO voter identity — only the identity-free
 * {@link PublishedResultsView}.
 *
 * Pure TypeScript — no framework / IO imports.
 */
import type { PublishedResultsView, ResultsQueryPort, TallyResultRepository } from "./ports";

/** Application-layer {@link ResultsQueryPort} over {@link TallyResultRepository}. */
export class TallyResultsQuery implements ResultsQueryPort {
  constructor(private readonly results: TallyResultRepository) {}

  /**
   * Returns the published results for `electionId`, or `null` when the tally has
   * not been published yet (fail-closed public read).
   */
  async getPublishedResults(electionId: string): Promise<PublishedResultsView | null> {
    return this.results.findPublishedResults(electionId);
  }
}
