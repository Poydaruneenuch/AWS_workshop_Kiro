/**
 * toEventEnvelope — maps the pure {@link DomainEvent}s recorded by the
 * {@link TallySession} aggregate (`counting.votes.tallied`,
 * `counting.results.published`) into the canonical {@link DomainEventEnvelope}
 * the {@link EventBus} / transactional outbox transports.
 *
 * Application-layer glue only: no framework / IO imports. The event id uses the
 * Web-standard `crypto.randomUUID()` global (Node 20) so consumers can dedupe
 * at-least-once delivery by `eventId` (idempotent consumption).
 *
 * Mirrors vote-crypto's `support/event-envelope.ts`. Every event emitted by
 * this unit originates from the TallySession aggregate, so the aggregate type
 * is constant. The payloads carry ONLY `{ electionId, … }` — no identity, no
 * totals, no ballot content.
 *
 * Pure TypeScript.
 */
import type { DomainEventEnvelope } from "@election/shared-types";

import { DomainEvent } from "../../../../core/domain";

/** A {@link DomainEvent} that exposes a serializable envelope payload. */
interface DomainEventWithPayload extends DomainEvent {
  /** The event-specific payload body. */
  readonly payload: unknown;
}

/** Aggregate type name stamped on counting-results event envelopes. */
export const TALLY_SESSION_AGGREGATE_TYPE = "TallySession";

function newEventId(): string {
  return globalThis.crypto.randomUUID();
}

/**
 * Wraps a recorded domain event in a {@link DomainEventEnvelope}.
 *
 * @param event - a domain event exposing a `payload` getter
 *   (`VotesTalliedEvent` / `ResultsPublishedEvent` do).
 * @param version - payload schema version (defaults to 1 by convention).
 */
export function toEventEnvelope(event: DomainEvent, version = 1): DomainEventEnvelope {
  const payload = (event as DomainEventWithPayload).payload;
  return {
    eventId: newEventId(),
    eventName: event.eventName,
    version,
    aggregateId: event.aggregateId,
    aggregateType: TALLY_SESSION_AGGREGATE_TYPE,
    occurredAt: event.occurredAt.toISOString(),
    payload,
  };
}
