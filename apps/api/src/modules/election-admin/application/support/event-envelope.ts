/**
 * toEventEnvelope — maps a pure {@link DomainEvent} recorded by the
 * election-admin aggregates ({@link Election} / {@link PollSchedule}) into the
 * canonical {@link DomainEventEnvelope} the {@link EventBus} / transactional
 * outbox transports.
 *
 * Application-layer glue only: no framework / IO imports. The event id uses the
 * Web-standard `crypto.randomUUID()` global (Node 20) so consumers can dedupe
 * at-least-once delivery by `eventId` (idempotent consumption).
 *
 * The aggregate type is inferred from the event-name prefix
 * (`admin.election.*` → Election, `admin.poll.*` → PollSchedule), since both
 * aggregates raise events through this single mapping.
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

/** Aggregate type name stamped on Election event envelopes. */
export const ELECTION_AGGREGATE_TYPE = "Election";

/** Aggregate type name stamped on PollSchedule event envelopes. */
export const POLL_SCHEDULE_AGGREGATE_TYPE = "PollSchedule";

function newEventId(): string {
  return globalThis.crypto.randomUUID();
}

/** Infers the aggregate type from an event name prefix. */
function aggregateTypeFor(eventName: string): string {
  if (eventName.startsWith("admin.poll.")) {
    return POLL_SCHEDULE_AGGREGATE_TYPE;
  }
  if (eventName.startsWith("admin.election.")) {
    return ELECTION_AGGREGATE_TYPE;
  }
  return "Unknown";
}

/**
 * Wraps a recorded domain event in a {@link DomainEventEnvelope}.
 *
 * @param event - a domain event exposing a `payload` getter (all election-admin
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
    aggregateType: aggregateTypeFor(event.eventName),
    occurredAt: event.occurredAt.toISOString(),
    payload,
  };
}
