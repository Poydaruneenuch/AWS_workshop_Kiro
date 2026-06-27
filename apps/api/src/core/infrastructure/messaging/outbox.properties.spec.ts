/**
 * Correctness property P4 — Outbox at-least-once + idempotency (correctness.md).
 *
 * "ทุก event ที่เขียน outbox ต้องถูก dispatch อย่างน้อยหนึ่งครั้ง และการ dispatch ซ้ำ
 *  ต้องไม่เปลี่ยนผลลัพธ์ฝั่ง consumer (idempotent by eventId)."
 *
 * Validates the framework-free dispatch model (`dispatchWithRetries` +
 * `IdempotentSink`) plus the real drain loop (`drainOutbox`) against a fake
 * store that re-delivers events (modelling at-least-once redelivery / retries).
 *
 * Runs in the `pbt` Vitest project (include: ** /*.properties.spec.ts). Pure —
 * no NestJS / Prisma imported here.
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  IdempotentSink,
  dispatchWithRetries,
  drainOutbox,
  type DispatchableEvent,
  type OutboxRecord,
  type OutboxStore,
} from "./outbox-dispatch";

// correctness.md Test Configuration: 300 runs per property.
const NUM_RUNS = 300;

/** eventArb — eventId (UUID) + name (`[domain].[entity].[action]`) + payload. */
const eventArb: fc.Arbitrary<DispatchableEvent> = fc.record({
  id: fc.uuid(),
  name: fc.constantFrom(
    "voting.ballot.confirmed",
    "crypto.vote.submitted",
    "admin.poll.closed",
    "counting.results.published",
  ),
  payload: fc.jsonValue(),
});

describe("P4: Outbox at-least-once + idempotency", () => {
  it("every written event is processed, duplicates idempotent (model)", () => {
    fc.assert(
      fc.property(
        fc.array(eventArb, { minLength: 1, maxLength: 100 }),
        fc.array(fc.nat(), { maxLength: 100 }), // arbitrary retry / redelivery order
        (events, retries) => {
          const sink = new IdempotentSink();
          dispatchWithRetries(events, retries, sink);

          const expected = new Set(events.map((e) => e.id));
          // at-least-once → every event id is observed.
          expect(sink.uniqueProcessed()).toEqual(expected);
          // idempotent → effects applied exactly once per distinct id.
          expect(sink.size).toBe(expected.size);
          expect(sink.processedInOrder()).toHaveLength(expected.size);
          // duplicates were actually delivered (otherwise the test is vacuous).
          expect(sink.totalDeliveries).toBe(events.length + retries.length);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("re-dispatching the exact same batch never changes consumer state", () => {
    fc.assert(
      fc.property(
        fc.array(eventArb, { minLength: 1, maxLength: 100 }),
        fc.integer({ min: 1, max: 5 }),
        (events, rounds) => {
          const sink = new IdempotentSink();
          for (let round = 0; round < rounds; round += 1) {
            for (const event of events) {
              sink.process(event);
            }
          }
          expect(sink.uniqueProcessed()).toEqual(
            new Set(events.map((e) => e.id)),
          );
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("drainOutbox eventually dispatches every row despite transient publish failures", async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(eventArb, { minLength: 1, maxLength: 40 }),
        // For each drain attempt, whether the publisher fails this round.
        fc.array(fc.boolean(), { minLength: 1, maxLength: 20 }),
        async (events, failurePattern) => {
          // Build an in-memory outbox store with the events pending.
          const rows = new Map<string, OutboxRecord & { publishedAt: Date | null }>();
          let createdSeq = 0;
          for (const event of events) {
            // Last-write-wins on duplicate ids, matching a unique row id.
            rows.set(event.id, {
              id: event.id,
              eventName: event.name,
              payload: event,
              createdAt: new Date(createdSeq++),
              publishedAt: null,
            });
          }

          const sink = new IdempotentSink();
          const store: OutboxStore = {
            async fetchUnpublished(limit) {
              return [...rows.values()]
                .filter((r) => r.publishedAt === null)
                .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
                .slice(0, limit);
            },
            async markPublished(id) {
              const row = rows.get(id);
              if (row && row.publishedAt === null) {
                row.publishedAt = new Date();
              }
            },
          };

          // Drain repeatedly; some rounds the publisher rejects (transient).
          let round = 0;
          // Bounded loop: at most failurePattern.length forced rounds, then
          // drain until everything is published.
          for (; round < failurePattern.length; round += 1) {
            const fail = failurePattern[round];
            await drainOutbox(store, {
              async publish(record) {
                if (fail) {
                  throw new Error("transient publish failure");
                }
                sink.process({
                  id: record.id,
                  name: record.eventName,
                  payload: record.payload,
                });
              },
            });
          }
          // Final clean drains until the outbox is empty.
          let guard = 0;
          while (
            [...rows.values()].some((r) => r.publishedAt === null) &&
            guard < events.length + 5
          ) {
            await drainOutbox(store, {
              async publish(record) {
                sink.process({
                  id: record.id,
                  name: record.eventName,
                  payload: record.payload,
                });
              },
            });
            guard += 1;
          }

          const expected = new Set(events.map((e) => e.id));
          // at-least-once: all rows dispatched and now published.
          expect(sink.uniqueProcessed()).toEqual(expected);
          expect([...rows.values()].every((r) => r.publishedAt !== null)).toBe(
            true,
          );
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("edge case: a single event dispatched many times stays idempotent", () => {
    const event: DispatchableEvent = {
      id: "11111111-1111-4111-8111-111111111111",
      name: "voting.ballot.confirmed",
      payload: { ballotSessionId: "abc" },
    };
    const sink = new IdempotentSink();
    for (let i = 0; i < 50; i += 1) {
      sink.process(event);
    }
    expect(sink.uniqueProcessed()).toEqual(new Set([event.id]));
    expect(sink.size).toBe(1);
    expect(sink.totalDeliveries).toBe(50);
  });
});
