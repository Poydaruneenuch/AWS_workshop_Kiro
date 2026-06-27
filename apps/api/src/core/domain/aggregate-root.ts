/**
 * AggregateRoot — base class for aggregate roots.
 *
 * An aggregate root is an {@link Entity} that is the consistency boundary for a
 * cluster of domain objects and the only place domain events are recorded.
 * Recorded events are pulled and published by the infrastructure layer after a
 * successful unit of work (transactional outbox).
 *
 * Pure TypeScript — no framework / IO imports.
 */

import { DomainEvent } from "./domain-event";
import { Entity } from "./entity";

/** Base class for aggregate roots that record domain events. */
export abstract class AggregateRoot<TId> extends Entity<TId> {
  private readonly _domainEvents: DomainEvent[] = [];

  /** Domain events recorded since the last {@link pullDomainEvents}. */
  get domainEvents(): readonly DomainEvent[] {
    return this._domainEvents;
  }

  /** Records a domain event to be published after the unit of work commits. */
  protected addDomainEvent(event: DomainEvent): void {
    this._domainEvents.push(event);
  }

  /** Clears recorded events without returning them. */
  clearDomainEvents(): void {
    this._domainEvents.length = 0;
  }

  /** Returns and clears the recorded events (atomically from the caller's view). */
  pullDomainEvents(): DomainEvent[] {
    const events = [...this._domainEvents];
    this._domainEvents.length = 0;
    return events;
  }
}
