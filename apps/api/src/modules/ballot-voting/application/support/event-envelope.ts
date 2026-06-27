/**
 * toEventEnvelope — maps a pure {@link DomainEvent} recorded by the
 * {@link BallotSession} aggregate into the canonical {@link DomainEventEnvelope}
 * the {@link EventBus} / transactional outbox transports.
 *
 * Application-layer glue only: no framework / IO imports. The event id uses the
 * Web-standard `crypto.randomUUID()` global (Node 20) so consumers can dedupe
 * at-least-once delivery by `eventId` (idempotent consumption).
 *
 * Both ballot-voting events (`voting.ballot.confirmed`, `voting.receipt.issued`)
 * originate from the BallotSession aggregate, so the aggregate type is constant.
 * Payloads carry NO ballot content (secrecy, P-BV3).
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

/** Aggregate type name stamped on ballot-voting event envelopes. */
export const BALLOT_SESSION_AGGREGATE_TYPE = "BallotSession";

function newEventId(): string {
  return globalThis.crypto.randomUUID();
}

/**
 * Wraps a recorded domain event in a {@link DomainEventEnvelope}.
 *
 * @param event - a domain event exposing a `payload` getter (both ballot-voting
 *   events do).
 * @param version - payload schema version (defaults to 1 by convention).
 */
export function toEventEnvelope(event: DomainEvent, version = 1): DomainEventEnvelope {
  const payload = (event as DomainEventWithPayload).payload;
  return {
    eventId: newEventId(),
    eventName: event.eventName,
    version,
    aggregateId: event.aggregateId,
    aggregateType: BALLOT_SESSION_AGGREGATE_TYPE,
    occurredAt: event.occurredAt.toISOString(),
    payload,
  };
}
