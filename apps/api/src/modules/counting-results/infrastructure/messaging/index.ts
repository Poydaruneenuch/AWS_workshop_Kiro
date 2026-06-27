/**
 * counting-results messaging infrastructure
 * (`modules/counting-results/infrastructure/messaging`).
 *
 * Idempotent consumer of `admin.poll.closed` (US-013.1 / D3-4) that transitions
 * the election's TallySession to READY once the poll has closed and a threshold
 * key exists (fail-closed). Wire at the composition root (Phase 6) via the
 * {@link POLL_CLOSED_CONSUMER} / {@link PROCESSED_EVENT_REGISTRY} tokens.
 */
export {
  PollClosedConsumer,
  POLL_CLOSED_EVENT,
  type PollClosedConsumerDeps,
  type PollClosedConsumerLogger,
} from "./poll-closed-consumer";
export { POLL_CLOSED_CONSUMER, PROCESSED_EVENT_REGISTRY } from "./messaging.tokens";
