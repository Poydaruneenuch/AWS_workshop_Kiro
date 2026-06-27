/**
 * Dependency-injection tokens for the counting-results messaging infrastructure
 * (`modules/counting-results/infrastructure/messaging`).
 *
 * The composition root (Phase 6) binds these symbols so wiring depends on
 * abstractions rather than the concrete consumer — preserving the Clean
 * Architecture dependency rule (mirrors voter-registration's messaging tokens).
 */

/** Token bound to the {@link PollClosedConsumer} instance. */
export const POLL_CLOSED_CONSUMER = Symbol.for(
  "election.countingResults.pollClosedConsumer",
);

/**
 * Token bound to the `ProcessedEventRegistry` the poll-closed consumer uses for
 * eventId-keyed dedupe (RedisProcessedEventRegistry in production).
 */
export const PROCESSED_EVENT_REGISTRY = Symbol.for(
  "election.countingResults.processedEventRegistry",
);
