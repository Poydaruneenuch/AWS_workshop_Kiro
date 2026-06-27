/**
 * Outbox dispatch — pure core logic (core/infrastructure/messaging).
 *
 * This file is deliberately framework- and IO-free: no NestJS, no Prisma, no
 * `eventemitter2`. It holds the transactional-outbox dispatch model so it can be
 * exercised directly by property-based tests (correctness.md P4) and plain unit
 * tests with in-memory fakes, and reused by the NestJS {@link OutboxDispatcher}
 * adapter through the {@link OutboxStore} / {@link OutboxPublisher} ports below.
 *
 * Delivery semantics implemented here:
 *   - **at-least-once** — a record is marked published *only after* a successful
 *     publish. A publish failure leaves `publishedAt = NULL`, so the next drain
 *     re-delivers it. Crashes between publish and mark-published also cause
 *     re-delivery. Consumers therefore observe each event one-or-more times.
 *   - **idempotent consumption** — duplicates are absorbed by keying on the
 *     event id (the outbox row id == `DomainEventEnvelope.eventId`). The
 *     {@link IdempotentSink} helper (and {@link makeIdempotentHandler}) give
 *     consumers a ready-made dedupe-by-id boundary.
 *   - **per-aggregate ordering** — drains fetch unpublished rows ordered by
 *     `createdAt` (see {@link OutboxStore.fetchUnpublished}); events from one
 *     aggregate are written in causal order within their unit of work.
 */

/**
 * Minimal event shape used by the dispatch model and the {@link IdempotentSink}.
 * `id` is the globally-unique event id (a UUID) used for idempotency; it maps to
 * `DomainEventEnvelope.eventId` / the `OutboxEvent` row id.
 */
export interface DispatchableEvent<TPayload = unknown> {
  /** Globally-unique event id (UUID) — the idempotency key. */
  readonly id: string;
  /** Event name in `[domain].[entity].[action]` form. */
  readonly name: string;
  /** Event-specific payload. */
  readonly payload: TPayload;
}

/**
 * Consumer-side idempotency boundary: delivers each distinct event id at most
 * once, absorbing the duplicate deliveries implied by at-least-once dispatch.
 *
 * Doubles as the dispatch-model sink in P4: feed it the same events any number
 * of times and `uniqueProcessed()` always equals the set of distinct ids.
 */
export class IdempotentSink<TPayload = unknown> {
  private readonly seen = new Set<string>();
  private readonly order: Array<DispatchableEvent<TPayload>> = [];
  private deliveries = 0;

  /**
   * Offers an event to the sink.
   * @returns `true` when processed for the first time, `false` when the id was
   *   already seen (the duplicate is ignored — idempotent).
   */
  process(event: DispatchableEvent<TPayload>): boolean {
    this.deliveries += 1;
    if (this.seen.has(event.id)) {
      return false;
    }
    this.seen.add(event.id);
    this.order.push(event);
    return true;
  }

  /** Whether `id` has already been processed. */
  has(id: string): boolean {
    return this.seen.has(id);
  }

  /** The set of distinct event ids processed so far. */
  uniqueProcessed(): Set<string> {
    return new Set(this.seen);
  }

  /** Distinct events in first-seen order (effects applied exactly once each). */
  processedInOrder(): ReadonlyArray<DispatchableEvent<TPayload>> {
    return [...this.order];
  }

  /** Count of distinct events processed. */
  get size(): number {
    return this.seen.size;
  }

  /** Total offers received, including ignored duplicates. */
  get totalDeliveries(): number {
    return this.deliveries;
  }
}

/**
 * Drives the dispatch model for P4: delivers every event at least once, then
 * replays an arbitrary sequence of re-deliveries (modelling retries / crash
 * recovery under at-least-once). The sink absorbs duplicates idempotently.
 *
 * @param events  events written to the outbox.
 * @param retries arbitrary indices selecting events to re-deliver (mod length).
 * @param sink    the idempotent consumer boundary.
 */
export function dispatchWithRetries<TPayload>(
  events: ReadonlyArray<DispatchableEvent<TPayload>>,
  retries: ReadonlyArray<number>,
  sink: IdempotentSink<TPayload>,
): void {
  // First pass: every outbox event is delivered at least once.
  for (const event of events) {
    sink.process(event);
  }
  // Re-deliveries: at-least-once means events may arrive again in any order.
  if (events.length === 0) {
    return;
  }
  for (const r of retries) {
    const index = Math.abs(r) % events.length;
    sink.process(events[index]);
  }
}

/** A persisted outbox row (storage-shape, framework-free). */
export interface OutboxRecord<TPayload = unknown> {
  /** Row id — equals the event id (`DomainEventEnvelope.eventId`). */
  readonly id: string;
  /** Event name in `[domain].[entity].[action]` form. */
  readonly eventName: string;
  /** Serialized {@link DomainEventEnvelope} (stored as JSON). */
  readonly payload: TPayload;
  /** When the row was written (drives per-aggregate ordering). */
  readonly createdAt: Date;
  /** When the event was published, or `null` while pending. */
  readonly publishedAt: Date | null;
}

/**
 * Read/mark port over the outbox table, used by {@link drainOutbox}. Implemented
 * for Postgres by `PrismaOutboxStore`; faked in unit tests.
 */
export interface OutboxStore {
  /**
   * Returns up to `limit` unpublished rows (`publishedAt IS NULL`) ordered by
   * `createdAt` ascending (FIFO / per-aggregate causal order).
   */
  fetchUnpublished(limit: number): Promise<Array<OutboxRecord>>;
  /** Marks the row published (idempotent — a second call is a no-op). */
  markPublished(id: string): Promise<void>;
}

/** Publishes a single outbox record to subscribers (e.g. via the EventBus). */
export interface OutboxPublisher {
  publish(record: OutboxRecord): Promise<void>;
}

/** Minimal logger surface used by {@link drainOutbox} (optional). */
export interface DrainLogger {
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}

/** Options for a single {@link drainOutbox} pass. */
export interface DrainOptions {
  /** Max rows to dispatch in one pass (default 100). */
  readonly batchSize?: number;
  /** Optional logger for publish failures. */
  readonly logger?: DrainLogger;
}

/** Outcome of one {@link drainOutbox} pass. */
export interface DrainResult {
  /** Rows scanned this pass. */
  readonly scanned: number;
  /** Rows published + marked published this pass. */
  readonly dispatched: number;
  /** Rows whose publish failed (left pending for retry). */
  readonly failed: number;
}

/**
 * Drains one batch of pending outbox rows. Publishes each row *before* marking
 * it published (at-least-once); a publish failure is logged and the row is left
 * pending so a later drain retries it. A failure on one row does not abort the
 * batch. Pure with respect to its injected {@link OutboxStore} /
 * {@link OutboxPublisher}, so it is unit-testable without a database.
 */
export async function drainOutbox(
  store: OutboxStore,
  publisher: OutboxPublisher,
  options: DrainOptions = {},
): Promise<DrainResult> {
  const batchSize = options.batchSize ?? 100;
  const logger = options.logger;
  const batch = await store.fetchUnpublished(batchSize);

  let dispatched = 0;
  let failed = 0;

  for (const record of batch) {
    try {
      await publisher.publish(record);
      // Mark published only after a successful publish → at-least-once.
      await store.markPublished(record.id);
      dispatched += 1;
    } catch (error) {
      failed += 1;
      logger?.error("outbox dispatch failed; will retry", {
        eventId: record.id,
        eventName: record.eventName,
        error: error instanceof Error ? error.message : String(error),
      });
      // Leave publishedAt = NULL; the next drain re-delivers this event.
    }
  }

  return { scanned: batch.length, dispatched, failed };
}
