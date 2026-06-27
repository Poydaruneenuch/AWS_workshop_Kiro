/**
 * toEventEnvelope — maps a pure {@link DomainEvent} recorded by the
 * voter-registration aggregates ({@link OnlineRegistration} /
 * {@link VoteCastStatus}) into the canonical {@link DomainEventEnvelope} the
 * {@link EventBus} / transactional outbox transports.
 *
 * Application-layer glue only: no framework / IO imports. The event id uses the
 * Web-standard `crypto.randomUUID()` global (Node 20) so consumers can dedupe
 * at-least-once delivery by `eventId` (idempotent consumption).
 *
 * The aggregate type is inferred from the event-name prefix (lower-kebab
 * `[domain].[entity].[action]`):
 *   - `registration.voter.*` → OnlineRegistration
 *   - `registration.vote.*`  → VoteCastStatus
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

/** Aggregate type name stamped on OnlineRegistration event envelopes. */
export const ONLINE_REGISTRATION_AGGREGATE_TYPE = "OnlineRegistration";

/** Aggregate type name stamped on VoteCastStatus event envelopes. */
export const VOTE_CAST_STATUS_AGGREGATE_TYPE = "VoteCastStatus";

function newEventId(): string {
  return globalThis.crypto.randomUUID();
}

/** Infers the aggregate type from an event-name prefix. */
function aggregateTypeFor(eventName: string): string {
  if (eventName.startsWith("registration.vote.")) {
    return VOTE_CAST_STATUS_AGGREGATE_TYPE;
  }
  if (eventName.startsWith("registration.voter.")) {
    return ONLINE_REGISTRATION_AGGREGATE_TYPE;
  }
  return "Unknown";
}

/**
 * Wraps a recorded domain event in a {@link DomainEventEnvelope}.
 *
 * @param event - a domain event exposing a `payload` getter (all
 *   voter-registration events do).
 * @param version - payload schema version (defaults to 1 by convention).
 */
export function toEventEnvelope(event: DomainEvent, version = 1): DomainEventEnvelope {
  const payload = (event as DomainEventWithPayload).payload;
  return {
    eventId: newEventId(),
    eventName: event.eventName,
    version,
    aggregateId: event.aggregateId,
    aggregateType: aggregateTypeFor(event.eventName),
    occurredAt: event.occurredAt.toISOString(),
    payload,
  };
}
