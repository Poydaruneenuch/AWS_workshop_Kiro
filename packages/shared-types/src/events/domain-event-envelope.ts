/**
 * DomainEventEnvelope — the canonical wire/schema format for domain events
 * crossing the EventBus and transactional outbox.
 *
 * Event names follow the convention `[domain].[entity].[action]`
 * (implementation.md / tech.md), e.g. `voting.ballot.confirmed`. The envelope is
 * a stable contract consumed by every unit. Pure TypeScript — no framework / IO.
 */

/** Actor categories recorded on events and audit entries (data-model.md). */
export enum ActorType {
  VOTER = "VOTER",
  EC_ADMIN = "EC_ADMIN",
  OBSERVER = "OBSERVER",
  SYSTEM = "SYSTEM",
}

/** Pattern a valid event name must satisfy: `[domain].[entity].[action]`. */
export const DOMAIN_EVENT_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*){2}$/;

/** Validates an event name against the `[domain].[entity].[action]` convention. */
export function isValidEventName(name: string): boolean {
  return DOMAIN_EVENT_NAME_PATTERN.test(name);
}

/** Builds a convention-compliant event name from its three segments. */
export function makeEventName(domain: string, entity: string, action: string): string {
  const name = `${domain}.${entity}.${action}`;
  if (!isValidEventName(name)) {
    throw new RangeError(
      `Invalid event name "${name}": expected lower-kebab segments as [domain].[entity].[action]`,
    );
  }
  return name;
}

/** Correlation / tracing metadata carried alongside an event. */
export interface EventMetadata {
  /** Correlation id linking events to the originating request. */
  readonly correlationId?: string;
  /** Causation id: the event/command that caused this event. */
  readonly causationId?: string;
  /** Identifier of the actor that triggered the event. */
  readonly actorId?: string;
  /** Category of the triggering actor. */
  readonly actorType?: ActorType;
  /** Free-form, non-sensitive metadata (must not break unlinkability). */
  readonly [key: string]: unknown;
}

/**
 * Serializable envelope wrapping a domain event payload.
 * @typeParam TPayload - shape of the event-specific payload.
 */
export interface DomainEventEnvelope<TPayload = unknown> {
  /** Unique event identifier (UUID) — used for idempotent consumption. */
  readonly eventId: string;
  /** Event name in `[domain].[entity].[action]` form. */
  readonly eventName: string;
  /** Schema version of the payload (defaults to 1 by convention). */
  readonly version: number;
  /** Identifier of the aggregate that emitted the event. */
  readonly aggregateId: string;
  /** Optional aggregate type name (e.g. "Ballot"). */
  readonly aggregateType?: string;
  /** When the event occurred, as an ISO-8601 timestamp. */
  readonly occurredAt: string;
  /** Event-specific payload. */
  readonly payload: TPayload;
  /** Optional correlation / tracing metadata. */
  readonly metadata?: EventMetadata;
}
