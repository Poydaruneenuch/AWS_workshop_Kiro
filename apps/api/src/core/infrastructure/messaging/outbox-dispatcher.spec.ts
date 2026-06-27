/**
 * Unit tests (task 7.1) — OutboxDispatcher drain logic with an in-memory fake
 * store + fake EventBus. No NestJS container, no database.
 *
 * Verifies the transactional-outbox dispatch contract:
 *   - pending rows are published through the EventBus and marked published;
 *   - publishing happens before mark-published, and a publish failure leaves the
 *     row pending for retry (at-least-once);
 *   - rows drain in `createdAt` order (per-aggregate ordering);
 *   - the row id is carried as the envelope `eventId` (idempotency key);
 *   - concurrent drains are guarded against double-scan.
 *
 * Runs in the `unit` Vitest project (it is not under an `__tests__` folder, so
 * it is not treated as integration).
 */
import type {
  DomainEventEnvelope,
  EventBus,
  EventHandler,
  Subscription,
} from "@election/shared-types";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  OutboxDispatcher,
  type OutboxDispatcherOptions,
} from "./outbox-dispatcher";
import type { OutboxRecord, OutboxStore } from "./outbox-dispatch";

interface MutableRow extends OutboxRecord {
  publishedAt: Date | null;
}

/** In-memory {@link OutboxStore} used as the dispatcher's fake backend. */
class FakeOutboxStore implements OutboxStore {
  readonly rows: MutableRow[] = [];
  markPublishedCalls: string[] = [];

  add(row: Omit<MutableRow, "publishedAt"> & { publishedAt?: Date | null }): void {
    this.rows.push({ publishedAt: null, ...row });
  }

  async fetchUnpublished(limit: number): Promise<OutboxRecord[]> {
    return this.rows
      .filter((r) => r.publishedAt === null)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .slice(0, limit);
  }

  async markPublished(id: string): Promise<void> {
    this.markPublishedCalls.push(id);
    const row = this.rows.find((r) => r.id === id);
    if (row && row.publishedAt === null) {
      row.publishedAt = new Date();
    }
  }
}

/** Records published envelopes; `failTimes` makes the first N publishes throw. */
class FakeEventBus implements EventBus {
  readonly published: DomainEventEnvelope[] = [];
  failTimes = 0;

  async publish<TPayload>(event: DomainEventEnvelope<TPayload>): Promise<void> {
    if (this.failTimes > 0) {
      this.failTimes -= 1;
      throw new Error("publish failed");
    }
    this.published.push(event as DomainEventEnvelope);
  }

  subscribe<TPayload>(
    _eventName: string,
    _handler: EventHandler<TPayload>,
  ): Subscription {
    return { unsubscribe: () => undefined };
  }
}

function makeRow(
  id: string,
  eventName: string,
  createdAtMs: number,
  payload?: unknown,
): Omit<MutableRow, "publishedAt"> {
  const envelope: DomainEventEnvelope = {
    eventId: id,
    eventName,
    version: 1,
    aggregateId: id,
    occurredAt: new Date(createdAtMs).toISOString(),
    payload: payload ?? { value: id },
  };
  return {
    id,
    eventName,
    payload: envelope,
    createdAt: new Date(createdAtMs),
  };
}

function newDispatcher(
  store: OutboxStore,
  bus: EventBus,
  options?: OutboxDispatcherOptions,
): OutboxDispatcher {
  return new OutboxDispatcher(store, bus, undefined, {
    autoStart: false,
    pollIntervalMs: 1000,
    batchSize: 100,
    ...(options ?? {}),
  });
}

describe("OutboxDispatcher (unit, fake store)", () => {
  let store: FakeOutboxStore;
  let bus: FakeEventBus;

  beforeEach(() => {
    store = new FakeOutboxStore();
    bus = new FakeEventBus();
  });

  it("publishes pending rows and marks them published", async () => {
    store.add(makeRow("a", "voting.ballot.confirmed", 1));
    store.add(makeRow("b", "admin.poll.closed", 2));

    const result = await newDispatcher(store, bus).dispatchPending();

    expect(result).toEqual({ scanned: 2, dispatched: 2, failed: 0 });
    expect(bus.published.map((e) => e.eventId)).toEqual(["a", "b"]);
    expect(store.rows.every((r) => r.publishedAt !== null)).toBe(true);
  });

  it("carries the row id as the envelope eventId (idempotency key)", async () => {
    store.add(makeRow("evt-123", "crypto.vote.submitted", 1));

    await newDispatcher(store, bus).dispatchPending();

    expect(bus.published[0].eventId).toBe("evt-123");
    expect(bus.published[0].eventName).toBe("crypto.vote.submitted");
  });

  it("drains rows in createdAt order (per-aggregate ordering)", async () => {
    store.add(makeRow("late", "voting.ballot.confirmed", 30));
    store.add(makeRow("early", "voting.ballot.confirmed", 10));
    store.add(makeRow("mid", "voting.ballot.confirmed", 20));

    await newDispatcher(store, bus).dispatchPending();

    expect(bus.published.map((e) => e.eventId)).toEqual([
      "early",
      "mid",
      "late",
    ]);
  });

  it("leaves a row pending when publish fails, then dispatches it on retry (at-least-once)", async () => {
    store.add(makeRow("a", "voting.ballot.confirmed", 1));
    bus.failTimes = 1; // first publish throws

    const dispatcher = newDispatcher(store, bus);

    const first = await dispatcher.dispatchPending();
    expect(first).toEqual({ scanned: 1, dispatched: 0, failed: 1 });
    expect(store.rows[0].publishedAt).toBeNull(); // not marked published
    expect(store.markPublishedCalls).toEqual([]);

    const second = await dispatcher.dispatchPending();
    expect(second).toEqual({ scanned: 1, dispatched: 1, failed: 0 });
    expect(store.rows[0].publishedAt).not.toBeNull();
    expect(bus.published.map((e) => e.eventId)).toEqual(["a"]);
  });

  it("a failure on one row does not block the rest of the batch", async () => {
    store.add(makeRow("a", "voting.ballot.confirmed", 1));
    store.add(makeRow("b", "voting.ballot.confirmed", 2));
    store.add(makeRow("c", "voting.ballot.confirmed", 3));
    // Make only the first publish fail.
    bus.failTimes = 1;

    const result = await newDispatcher(store, bus).dispatchPending();

    expect(result.failed).toBe(1);
    expect(result.dispatched).toBe(2);
    // a stayed pending; b and c published.
    expect(store.rows.find((r) => r.id === "a")?.publishedAt).toBeNull();
    expect(store.rows.find((r) => r.id === "b")?.publishedAt).not.toBeNull();
    expect(store.rows.find((r) => r.id === "c")?.publishedAt).not.toBeNull();
  });

  it("respects batchSize", async () => {
    for (let i = 0; i < 5; i += 1) {
      store.add(makeRow(`e${i}`, "voting.ballot.confirmed", i));
    }

    const result = await newDispatcher(store, bus, {
      batchSize: 2,
    }).dispatchPending();

    expect(result.scanned).toBe(2);
    expect(result.dispatched).toBe(2);
  });

  it("guards against overlapping drains (re-entrancy)", async () => {
    store.add(makeRow("a", "voting.ballot.confirmed", 1));
    const dispatcher = newDispatcher(store, bus);

    const fetchSpy = vi.spyOn(store, "fetchUnpublished");
    const [first, second] = await Promise.all([
      dispatcher.dispatchPending(),
      dispatcher.dispatchPending(),
    ]);

    // Exactly one of the two concurrent calls actually scanned the store.
    const scannedCounts = [first.scanned, second.scanned].sort();
    expect(scannedCounts).toEqual([0, 1]);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("start()/stop() are idempotent and safe without autoStart", () => {
    const dispatcher = newDispatcher(store, bus, { pollIntervalMs: 10_000 });
    expect(() => {
      dispatcher.start();
      dispatcher.start();
      dispatcher.stop();
      dispatcher.stop();
    }).not.toThrow();
  });
});
