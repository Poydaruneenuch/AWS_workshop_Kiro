/**
 * public-dashboard messaging infrastructure
 * (`modules/public-dashboard/infrastructure/messaging`).
 *
 *   - ResultsPublishedConsumer — idempotent consumer of
 *     `counting.results.published` (US-022.3 / D3-3) that refreshes the public
 *     projection via RefreshResultsProjection (dedupe by eventId through a
 *     ProcessedEventRegistry; lifecycle on onModuleInit/Destroy).
 *   - InMemorySseResultsStreamPublisher — implements ResultsStreamPublisher as a
 *     per-instance, per-election in-process fan-out backing the SSE endpoint.
 *
 * Wire at the composition root (Phase 5) via the {@link RESULTS_PUBLISHED_CONSUMER},
 * {@link RESULTS_STREAM_PUBLISHER} and {@link PROCESSED_EVENT_REGISTRY} tokens.
 */
export {
  ResultsPublishedConsumer,
  RESULTS_PUBLISHED_EVENT,
  type ResultsPublishedConsumerDeps,
  type ResultsPublishedConsumerLogger,
  type RefreshResultsProjectionInvoker,
} from "./results-published-consumer";
export { InMemorySseResultsStreamPublisher } from "./in-memory-sse-results-stream.publisher";
export {
  RESULTS_PUBLISHED_CONSUMER,
  RESULTS_STREAM_PUBLISHER,
  PROCESSED_EVENT_REGISTRY,
} from "./messaging.tokens";
