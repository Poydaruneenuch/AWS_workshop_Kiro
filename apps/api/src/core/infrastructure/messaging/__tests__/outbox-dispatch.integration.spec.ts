/**
 * Integration test (task 7.4) — transactional Outbox end-to-end.
 *
 * Spins up a throwaway PostgreSQL via Testcontainers, applies the Prisma
 * migrations, then exercises the full outbox path:
 *   1. OutboxWriter writes an `OutboxEvent` row inside the same `UnitOfWork`
 *      transaction as a business write (atomic) → row exists, publishedAt NULL.
 *   2. A rolled-back unit of work writes NO outbox row (atomicity).
 *   3. OutboxDispatcher.dispatchPending() publishes pending rows through the
 *      EventBus (a subscriber receives the envelope, keyed by eventId) and marks
 *      them published.
 *   4. A second drain dispatches nothing (idempotent — already published).
 *
 * Belongs to the integration tier. Requires Docker + an installed/generated
 * Prisma client + `eventemitter2`; when those are absent the suite skips each
 * test instead of failing, so it is safe to collect anywhere.
 *
 * Matched by the integration include glob
 * `** /infrastructure/** /__tests__/** /*.spec.ts`.
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import type {
  DomainEventEnvelope,
  TransactionContext,
} from "@election/shared-types";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { PrismaService } from "../../persistence/prisma.service";
import type { PrismaUnitOfWork } from "../../persistence/prisma-unit-of-work";
import type { OutboxWriter } from "../outbox-writer";
import type { PrismaOutboxStore } from "../prisma-outbox-store";
import type { EventEmitter2EventBus } from "../event-bus.eventemitter2";
import type { OutboxDispatcher } from "../outbox-dispatcher";

const here = dirname(fileURLToPath(import.meta.url));
// __tests__ -> messaging -> infrastructure -> core -> src -> api -> apps -> root
const repoRoot = resolve(here, "../../../../../../../");

type StartedContainer = { getConnectionUri(): string; stop(): Promise<unknown> };

function makeEnvelope(
  eventName: string,
  payload: unknown,
): DomainEventEnvelope {
  return {
    eventId: randomUUID(),
    eventName,
    version: 1,
    aggregateId: randomUUID(),
    occurredAt: new Date().toISOString(),
    payload,
  };
}

describe("Transactional Outbox (integration)", () => {
  let container: StartedContainer | undefined;
  let prisma: PrismaService | undefined;
  let uow: PrismaUnitOfWork | undefined;
  let writer: OutboxWriter | undefined;
  let store: PrismaOutboxStore | undefined;
  let bus: EventEmitter2EventBus | undefined;
  let dispatcher: OutboxDispatcher | undefined;
  let skipReason: string | null = null;

  beforeAll(async () => {
    try {
      const { PostgreSqlContainer } = await import("@testcontainers/postgresql");
      container = await new PostgreSqlContainer("postgres:16-alpine").start();
      process.env.DATABASE_URL = container.getConnectionUri();

      execFileSync("pnpm", ["prisma", "migrate", "deploy"], {
        cwd: repoRoot,
        stdio: "inherit",
        env: process.env,
      });

      const persistence = await import("../../persistence/index");
      const messaging = await import("../index");

      prisma = new persistence.PrismaService();
      await prisma.$connect();
      uow = new persistence.PrismaUnitOfWork(prisma);
      writer = new messaging.OutboxWriter();
      store = new messaging.PrismaOutboxStore(prisma);
      bus = new messaging.EventEmitter2EventBus();
      dispatcher = new messaging.OutboxDispatcher(store, bus, undefined, {
        autoStart: false,
      });
    } catch (error) {
      skipReason = `integration prerequisites unavailable (Docker / generated Prisma client / eventemitter2): ${
        (error as Error).message
      }`;
    }
  }, 120_000);

  afterAll(async () => {
    dispatcher?.stop();
    if (prisma) {
      await prisma.$disconnect();
    }
    if (container) {
      await container.stop();
    }
  });

  it("writes the outbox row atomically with the business write", async (ctx) => {
    if (skipReason || !uow || !prisma || !writer) {
      return ctx.skip();
    }
    const code = `BKK-O${randomUUID().slice(0, 4)}`;
    const env = makeEnvelope("admin.poll.closed", { districtCode: code });

    await uow.run(async (txCtx: TransactionContext) => {
      // business write...
      const { fromTransactionContext } = await import(
        "../../persistence/index"
      );
      const tx = fromTransactionContext(txCtx);
      await tx.district.create({
        data: { code, name: "Outbox District", seatCount: 1 },
      });
      // ...and the outbox row, in the SAME transaction.
      await writer!.write(txCtx, env);
    });

    const row = await prisma.outboxEvent.findUnique({ where: { id: env.eventId } });
    expect(row).not.toBeNull();
    expect(row?.eventName).toBe("admin.poll.closed");
    expect(row?.publishedAt).toBeNull();
  });

  it("writes NO outbox row when the unit of work rolls back", async (ctx) => {
    if (skipReason || !uow || !prisma || !writer) {
      return ctx.skip();
    }
    const env = makeEnvelope("voting.ballot.confirmed", { ballotSessionId: "x" });
    const boom = new Error("intentional rollback");

    await expect(
      uow.run(async (txCtx: TransactionContext) => {
        await writer!.write(txCtx, env);
        throw boom;
      }),
    ).rejects.toBe(boom);

    const row = await prisma.outboxEvent.findUnique({ where: { id: env.eventId } });
    expect(row).toBeNull();
  });

  it("dispatches pending rows via the EventBus and marks them published", async (ctx) => {
    if (skipReason || !uow || !prisma || !writer || !bus || !dispatcher) {
      return ctx.skip();
    }
    const env = makeEnvelope("counting.results.published", {
      electionId: randomUUID(),
    });

    // Capture what a subscriber receives.
    const received: DomainEventEnvelope[] = [];
    const sub = bus.subscribe("counting.results.published", (e) => {
      received.push(e as DomainEventEnvelope);
    });

    await uow.run((txCtx: TransactionContext) => writer!.write(txCtx, env));

    // Confirm it is pending before dispatch.
    const before = await prisma.outboxEvent.findUnique({
      where: { id: env.eventId },
    });
    expect(before?.publishedAt).toBeNull();

    const result = await dispatcher.dispatchPending();
    sub.unsubscribe();

    expect(result.failed).toBe(0);
    expect(result.dispatched).toBeGreaterThanOrEqual(1);

    // Subscriber observed the event, keyed by the original eventId.
    const got = received.find((e) => e.eventId === env.eventId);
    expect(got).toBeDefined();
    expect(got?.eventName).toBe("counting.results.published");

    // Row is now marked published.
    const after = await prisma.outboxEvent.findUnique({
      where: { id: env.eventId },
    });
    expect(after?.publishedAt).not.toBeNull();
  });

  it("a second drain dispatches nothing already-published (idempotent)", async (ctx) => {
    if (skipReason || !prisma || !dispatcher) {
      return ctx.skip();
    }
    // All rows from prior tests are published; a fresh drain finds nothing new.
    const pendingBefore = await prisma.outboxEvent.count({
      where: { publishedAt: null },
    });
    const result = await dispatcher.dispatchPending();
    expect(result.scanned).toBe(pendingBefore);
    expect(result.failed).toBe(0);
  });
});
