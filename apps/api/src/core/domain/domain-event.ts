/**
 * DomainEvent — base class for in-process domain events.
 *
 * Domain events are raised by aggregates (see {@link AggregateRoot}) and later
 * published through the EventBus / transactional outbox by the infrastructure
 * layer. The canonical wire format is the `DomainEventEnvelope` in
 * `@election/shared-types`; this base is the pure in-domain representation.
 *
 * Event names follow the convention `[domain].[entity].[action]`
 * (implementation.md), e.g. `voting.ballot.confirmed`.
 *
 * Pure TypeScript — no framework / IO imports.
 */

/** Pattern that a valid domain event name must satisfy: `[domain].[entity].[action]`. */
export const DOMAIN_EVENT_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\.[a-z0-9]+(?:-[a-z0-9]+)*){2}$/;

/** Validates an event name against the `[domain].[entity].[action]` convention. */
export function isValidEventName(name: string): boolean {
  return DOMAIN_EVENT_NAME_PATTERN.test(name);
}

/** Base class for domain events. */
export abstract class DomainEvent {
  /** Event name in `[domain].[entity].[action]` form. */
  readonly eventName: string;
  /** Identifier of the aggregate that raised the event. */
  readonly aggregateId: string;
  /** When the event occurred (set at construction). */
  readonly occurredAt: Date;

  protected constructor(eventName: string, aggregateId: string, occurredAt: Date = new Date()) {
    this.eventName = eventName;
    this.aggregateId = aggregateId;
    this.occurredAt = occurredAt;
  }
}
