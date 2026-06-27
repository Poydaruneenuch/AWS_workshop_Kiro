/**
 * Messaging infrastructure adapters (core/infrastructure/messaging).
 *
 * In-process EventBus (EventEmitter2) + transactional Outbox (writer, Postgres
 * store, background dispatcher) implementing reliable, at-least-once domain
 * event delivery. Wire via `MessagingModule.forRoot()`.
 *
 * Delivery contract:
 *   - producers raise events and write them to the outbox atomically with the
 *     business write (`OutboxWriter.write` inside `UnitOfWork.run`);
 *   - the `OutboxDispatcher` publishes pending rows through the `EventBus` and
 *     marks them published (at-least-once);
 *   - consumers MUST be idempotent — wrap handlers with `makeIdempotentHandler`
 *     (or the `IdempotentSink`) to dedupe by `eventId`.
 */
export { EventEmitter2EventBus, type EventBusLogger } from "./event-bus.eventemitter2";
export { OutboxWriter } from "./outbox-writer";
export { PrismaOutboxStore } from "./prisma-outbox-store";
export {
  OutboxDispatcher,
  DEFAULT_OUTBOX_DISPATCHER_OPTIONS,
  type OutboxDispatcherOptions,
} from "./outbox-dispatcher";
export {
  MessagingModule,
  type MessagingModuleOptions,
} from "./messaging.module";

export {
  IdempotentSink,
  dispatchWithRetries,
  drainOutbox,
  type DispatchableEvent,
  type OutboxRecord,
  type OutboxStore,
  type OutboxPublisher,
  type DrainOptions,
  type DrainResult,
  type DrainLogger,
} from "./outbox-dispatch";
export {
  makeIdempotentHandler,
  InMemoryProcessedEventRegistry,
  type ProcessedEventRegistry,
} from "./idempotent-event-handler";
export {
  envelopeToRow,
  recordToEnvelope,
  type OutboxRowData,
} from "./outbox-mapping";
export {
  EVENT_BUS,
  OUTBOX_STORE,
  OUTBOX_WRITER,
  OUTBOX_DISPATCHER_OPTIONS,
} from "./messaging.tokens";
