/**
 * toEventEnvelope — maps the pure {@link DomainEvent} recorded by the
 * {@link EncryptedVote} aggregate (`crypto.vote.submitted`) into the canonical
 * {@link DomainEventEnvelope} the {@link EventBus} / transactional outbox
 * transports.
 *
 * Application-layer glue only: no framework / IO imports. The event id uses the
 * Web-standard `crypto.randomUUID()` global (Node 20) so consumers can dedupe
 * at-least-once delivery by `eventId` (idempotent consumption).
 *
 * Mirrors ballot-voting's `support/event-envelope.ts`. The only event emitted by
 * this unit originates from the EncryptedVote aggregate, so the aggregate type
 * is constant. The payload carries NO identity / ballot content (P-VC1).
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

/** Aggregate type name stamped on vote-crypto event envelopes. */
export const ENCRYPTED_VOTE_AGGREGATE_TYPE = "EncryptedVote";

function newEventId(): string {
  return globalThis.crypto.randomUUID();
}

/**
 * Wraps a recorded domain event in a {@link DomainEventEnvelope}.
 *
 * @param event - a domain event exposing a `payload` getter
 *   (`CryptoVoteSubmittedEvent` does).
 * @param version - payload schema version (defaults to 1 by convention).
 */
export function toEventEnvelope(event: DomainEvent, version = 1): DomainEventEnvelope {
  const payload = (event as DomainEventWithPayload).payload;
  return {
    eventId: newEventId(),
    eventName: event.eventName,
    version,
    aggregateId: event.aggregateId,
    aggregateType: ENCRYPTED_VOTE_AGGREGATE_TYPE,
    occurredAt: event.occurredAt.toISOString(),
    payload,
  };
}
