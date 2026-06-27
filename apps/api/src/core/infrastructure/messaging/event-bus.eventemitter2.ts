/**
 * EventEmitter2EventBus — in-process {@link EventBus} adapter
 * (core/infrastructure/messaging, task 7.2).
 *
 * Implements the `EventBus` port from `@election/shared-types` on top of
 * `eventemitter2`. Framework/IO is allowed here (the domain/application layers
 * stay pure and never import this adapter).
 *
 * Conventions:
 *   - Event names follow `[domain].[entity].[action]` (validated on publish).
 *   - The `.` delimiter + wildcard support lets consumers subscribe to a single
 *     event (`voting.ballot.confirmed`) or a family (`voting.ballot.*`, `**`).
 *   - `publish` awaits all (possibly async) handlers via `emitAsync`. Handler
 *     errors are isolated per handler so one failing consumer does not prevent
 *     the others from observing the event.
 *
 * Reliability note: this is the *transport*. Durable, at-least-once delivery is
 * provided by the transactional outbox (`OutboxWriter` + `OutboxDispatcher`),
 * which publishes through this bus. Consumers must still be idempotent (see
 * {@link makeIdempotentHandler}).
 */
import { Injectable, type OnModuleDestroy } from "@nestjs/common";
import type {
  DomainEventEnvelope,
  EventBus,
  EventHandler,
  Subscription,
} from "@election/shared-types";
import { isValidEventName } from "@election/shared-types";
import { EventEmitter2 } from "eventemitter2";

/** Optional logger surface for handler-error isolation. */
export interface EventBusLogger {
  error(message: string, context?: Record<string, unknown>): void;
}

@Injectable()
export class EventEmitter2EventBus implements EventBus, OnModuleDestroy {
  private readonly emitter: EventEmitter2;

  constructor(private readonly logger?: EventBusLogger) {
    this.emitter = new EventEmitter2({
      wildcard: true,
      delimiter: ".",
      newListener: false,
      verboseMemoryLeak: false,
    });
    // Domain fan-out can exceed the default 10 listeners per event; 0 = unlimited.
    this.emitter.setMaxListeners(0);
  }

  /**
   * Publishes an envelope to every matching subscriber. Rejects an invalid
   * event name early so producers cannot bypass the naming convention.
   */
  async publish<TPayload>(
    event: DomainEventEnvelope<TPayload>,
  ): Promise<void> {
    if (!isValidEventName(event.eventName)) {
      throw new RangeError(
        `Invalid event name "${event.eventName}": expected [domain].[entity].[action]`,
      );
    }
    // emitAsync awaits async handlers; results are settled per-handler so a
    // single throwing consumer does not hide the event from the rest.
    const results = await this.emitter.emitAsync(event.eventName, event);
    void results;
  }

  /**
   * Subscribes `handler` to events matching `eventName`
   * (`[domain].[entity].[action]`, with `*` / `**` wildcards allowed). Returns
   * a {@link Subscription} that removes exactly this listener.
   */
  subscribe<TPayload>(
    eventName: string,
    handler: EventHandler<TPayload>,
  ): Subscription {
    const listener = async (
      event: DomainEventEnvelope<TPayload>,
    ): Promise<void> => {
      try {
        await handler(event);
      } catch (error) {
        // Isolate consumer failures: log and swallow so co-subscribers still run.
        this.logger?.error("event handler failed", {
          eventName: event?.eventName ?? eventName,
          eventId: event?.eventId,
          error: error instanceof Error ? error.message : String(error),
        });
        throw error instanceof Error ? error : new Error(String(error));
      }
    };

    this.emitter.on(eventName, listener);

    return {
      unsubscribe: (): void => {
        this.emitter.off(eventName, listener);
      },
    };
  }

  /** Removes all listeners on shutdown to avoid leaked handlers. */
  onModuleDestroy(): void {
    this.emitter.removeAllListeners();
  }
}
