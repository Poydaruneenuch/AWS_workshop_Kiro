/**
 * EventBus port — in-process domain event dispatch (implemented by the
 * EventEmitter2 + transactional outbox adapter, task 7.x).
 *
 * Pure TypeScript — no framework / IO imports. Adapters may throw
 * `DependencyUnavailableError` when the underlying transport is unavailable.
 */

import type { DomainEventEnvelope } from "../events/domain-event-envelope";

/** Handles a delivered event; may be async. Must be idempotent (at-least-once). */
export type EventHandler<TPayload = unknown> = (
  event: DomainEventEnvelope<TPayload>,
) => void | Promise<void>;

/** Handle returned by {@link EventBus.subscribe} to cancel a subscription. */
export interface Subscription {
  unsubscribe(): void;
}

/** Publish/subscribe contract for domain events. */
export interface EventBus {
  /** Publishes an event envelope to all subscribers (via the outbox). */
  publish<TPayload>(event: DomainEventEnvelope<TPayload>): Promise<void>;
  /**
   * Subscribes a handler to events matching `eventName`
   * (`[domain].[entity].[action]`). Returns a {@link Subscription}.
   */
  subscribe<TPayload>(eventName: string, handler: EventHandler<TPayload>): Subscription;
}
