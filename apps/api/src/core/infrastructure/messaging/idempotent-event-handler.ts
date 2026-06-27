/**
 * Idempotent consumer helpers (core/infrastructure/messaging).
 *
 * Because the outbox dispatches **at-least-once**, every consumer must be
 * idempotent: handling the same `eventId` twice must not change its effect.
 * These helpers wrap a consumer's {@link EventHandler} with a dedupe-by-eventId
 * boundary so handlers can be written as if delivery were exactly-once.
 *
 * Pure TypeScript — no framework / IO imports (only `@election/shared-types`).
 */
import type {
  DomainEventEnvelope,
  EventHandler,
} from "@election/shared-types";

/**
 * Records which event ids a consumer has already processed. The default
 * in-memory implementation is per-process; durable consumers (surviving
 * restarts) should back this with a persisted "processed events" table.
 */
export interface ProcessedEventRegistry {
  /** Whether `eventId` has already been processed. */
  has(eventId: string): boolean | Promise<boolean>;
  /** Marks `eventId` as processed. */
  add(eventId: string): void | Promise<void>;
}

/** Default in-memory {@link ProcessedEventRegistry} (per-process dedupe). */
export class InMemoryProcessedEventRegistry implements ProcessedEventRegistry {
  private readonly seen = new Set<string>();

  has(eventId: string): boolean {
    return this.seen.has(eventId);
  }

  add(eventId: string): void {
    this.seen.add(eventId);
  }

  /** Number of distinct event ids recorded. */
  get size(): number {
    return this.seen.size;
  }
}

/**
 * Wraps `handler` so each distinct `event.eventId` is delivered at most once.
 * Duplicate deliveries (the price of at-least-once) are skipped.
 *
 * @param handler  the consumer's real handler.
 * @param registry processed-id store (defaults to in-memory, per-process).
 * @returns an {@link EventHandler} safe to pass to `EventBus.subscribe`.
 */
export function makeIdempotentHandler<TPayload = unknown>(
  handler: EventHandler<TPayload>,
  registry: ProcessedEventRegistry = new InMemoryProcessedEventRegistry(),
): EventHandler<TPayload> {
  return async (event: DomainEventEnvelope<TPayload>): Promise<void> => {
    if (await registry.has(event.eventId)) {
      return;
    }
    await handler(event);
    // Mark processed only after the handler succeeds, so a thrown handler is
    // retried on the next at-least-once delivery rather than silently dropped.
    await registry.add(event.eventId);
  };
}
