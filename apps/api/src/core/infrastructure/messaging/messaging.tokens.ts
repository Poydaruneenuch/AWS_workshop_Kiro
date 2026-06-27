/**
 * Dependency-injection tokens for the messaging infrastructure
 * (core/infrastructure/messaging).
 *
 * Application / interface code depends on the abstract contracts (the
 * {@link EventBus} port, the outbox store / writer) via these symbols rather
 * than importing the concrete EventEmitter2 / Prisma adapters — preserving the
 * Clean Architecture dependency rule.
 */

/** Token bound to the {@link EventBus} port (EventEmitter2EventBus adapter). */
export const EVENT_BUS = Symbol.for("election.core.eventBus");

/** Token bound to the `OutboxStore` (PrismaOutboxStore adapter). */
export const OUTBOX_STORE = Symbol.for("election.core.outboxStore");

/** Token bound to the `OutboxWriter` (transactional outbox row writer). */
export const OUTBOX_WRITER = Symbol.for("election.core.outboxWriter");

/** Token bound to the {@link OutboxDispatcherOptions} for the background poller. */
export const OUTBOX_DISPATCHER_OPTIONS = Symbol.for(
  "election.core.outboxDispatcherOptions",
);
