/**
 * toEventEnvelope — maps a pure {@link DomainEvent} recorded by the
 * {@link AuthSession} aggregate into the canonical {@link DomainEventEnvelope}
 * the {@link EventBus} / transactional outbox transports.
 *
 * Application-layer glue only: no framework / IO imports. The event id uses the
 * Web-standard `crypto.randomUUID()` global (Node 20) so consumers can dedupe
 * at-least-once delivery by `eventId` (idempotent consumption).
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

/** The aggregate type name stamped on identity-auth event envelopes. */
export const AUTH_SESSION_AGGREGATE_TYPE = "AuthSession";

function newEventId(): string {
  return globalThis.crypto.randomUUID();
}

/**
 * Wraps a recorded domain event in a {@link DomainEventEnvelope}.
 *
 * @param event - a domain event exposing a `payload` getter (all identity-auth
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
    aggregateType: AUTH_SESSION_AGGREGATE_TYPE,
    occurredAt: event.occurredAt.toISOString(),
    payload,
  };
}
