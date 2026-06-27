/**
 * Dependency-injection tokens for the voter-registration messaging
 * infrastructure (`modules/voter-registration/infrastructure/messaging`).
 *
 * The composition root binds these symbols so wiring depends on abstractions
 * (the MarkVoteCast invoker, the processed-event registry) rather than the
 * concrete consumer — preserving the Clean Architecture dependency rule.
 */

/** Token bound to the {@link VoteSubmittedEventHandler} instance. */
export const VOTE_SUBMITTED_EVENT_HANDLER = Symbol.for(
  "election.voterRegistration.voteSubmittedEventHandler",
);

/**
 * Token bound to the `ProcessedEventRegistry` used for voteToken-keyed dedupe
 * (RedisProcessedEventRegistry in production).
 */
export const PROCESSED_EVENT_REGISTRY = Symbol.for(
  "election.voterRegistration.processedEventRegistry",
);
