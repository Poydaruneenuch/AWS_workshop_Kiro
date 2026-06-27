/**
 * Dependency-injection tokens for the public-dashboard messaging infrastructure
 * (`modules/public-dashboard/infrastructure/messaging`).
 *
 * The composition root (Phase 5) binds these symbols so wiring depends on
 * abstractions rather than the concrete consumer / publisher — preserving the
 * Clean Architecture dependency rule (mirrors counting-results' messaging
 * tokens).
 *
 * Metadata-free `Symbol.for` tokens keep DI robust under vitest/esbuild.
 */

/** Token bound to the {@link ResultsPublishedConsumer} instance. */
export const RESULTS_PUBLISHED_CONSUMER = Symbol.for(
  "election.publicDashboard.resultsPublishedConsumer",
);

/** Token bound to a `ResultsStreamPublisher` (InMemorySseResultsStreamPublisher). */
export const RESULTS_STREAM_PUBLISHER = Symbol.for(
  "election.publicDashboard.resultsStreamPublisher",
);

/**
 * Token bound to the `ProcessedEventRegistry` the results-published consumer uses
 * for eventId-keyed dedupe (RedisProcessedEventRegistry in production).
 */
export const PROCESSED_EVENT_REGISTRY = Symbol.for(
  "election.publicDashboard.processedEventRegistry",
);
