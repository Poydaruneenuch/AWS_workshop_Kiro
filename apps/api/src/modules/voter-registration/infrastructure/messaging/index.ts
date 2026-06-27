/**
 * voter-registration messaging infrastructure
 * (`modules/voter-registration/infrastructure/messaging`).
 *
 * Idempotent consumer of `crypto.vote.submitted` (US-003, D3-9) driving the
 * MarkVoteCast use case, plus a durable Redis-backed processed-event registry
 * for voteToken-keyed dedupe. Wire at the composition root via the
 * {@link VOTE_SUBMITTED_EVENT_HANDLER} / {@link PROCESSED_EVENT_REGISTRY} tokens.
 */
export {
  VoteSubmittedEventHandler,
  VOTE_SUBMITTED_EVENT,
  type VoteSubmittedEventHandlerDeps,
  type MarkVoteCastInvoker,
  type EventHandlerLogger,
} from "./vote-submitted-event-handler";
export {
  RedisProcessedEventRegistry,
  DEFAULT_PROCESSED_TTL_SECONDS,
  PROCESSED_KEY_PREFIX,
  type RedisProcessedEventRegistryOptions,
} from "./redis-processed-event-registry";
export {
  VOTE_SUBMITTED_EVENT_HANDLER,
  PROCESSED_EVENT_REGISTRY,
} from "./messaging.tokens";
