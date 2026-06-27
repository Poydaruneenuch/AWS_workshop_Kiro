/**
 * Integration test (task 4.3) — NestSchedulerAdapter leader-lock against a real
 * Redis started via Testcontainers.
 *
 * Verifies the single-fire guarantee from design Risk #1: when several adapter
 * instances (simulating a multi-instance modular monolith) each arm a trigger
 * for the same election + instant, only one acquires the Redis leader-lock and
 * invokes the use-case handler. Also checks per-instance idempotency and
 * cancellation.
 *
 * Vitest tier: integration project (matched by
 * `**\/infrastructure/**\/__tests__/**`), excluded from the unit tier — it
 * requires Docker, and skips gracefully when Docker is unavailable.
 */
import { Redis } from "ioredis";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  NestSchedulerAdapter,
  type PollTriggerHandlers,
} from "../nest-scheduler.adapter";

const REDIS_PORT = 6379;
const ELECTION = "election-2569";
const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** Counting trigger handlers shared across instances. */
class CountingHandlers implements PollTriggerHandlers {
  opens = 0;
  closes = 0;
  async openPoll(): Promise<void> {
    this.opens += 1;
  }
  async closePoll(): Promise<void> {
    this.closes += 1;
  }
}

describe("NestSchedulerAdapter leader-lock (integration)", () => {
  let container: StartedTestContainer | undefined;
  let client: Redis;
  let dockerAvailable = false;
  const adapters: NestSchedulerAdapter[] = [];

  beforeAll(async () => {
    try {
      container = await new GenericContainer("redis:7")
        .withExposedPorts(REDIS_PORT)
        .start();
      client = new Redis({
        host: container.getHost(),
        port: container.getMappedPort(REDIS_PORT),
        maxRetriesPerRequest: 2,
      });
      dockerAvailable = true;
    } catch (error) {
      console.warn("[skip] Docker/Redis unavailable for integration test:", error);
    }
  }, 120_000);

  afterAll(async () => {
    await client?.quit();
    await container?.stop();
  });

  afterEach(async () => {
    while (adapters.length > 0) {
      adapters.pop()?.onModuleDestroy();
    }
    if (dockerAvailable) {
      await client.flushall();
    }
  });

  function makeAdapter(handlers: PollTriggerHandlers): NestSchedulerAdapter {
    const adapter = new NestSchedulerAdapter({
      redis: client,
      handlers,
      options: { lockTtlMs: 5_000 },
    });
    adapters.push(adapter);
    return adapter;
  }

  it("fires the open trigger on exactly one instance", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const handlers = new CountingHandlers();
    const openAt = new Date(Date.now() + 50);

    // Three instances all arm the same trigger.
    const instances = [makeAdapter(handlers), makeAdapter(handlers), makeAdapter(handlers)];
    await Promise.all(instances.map((a) => a.scheduleOpen(ELECTION, openAt)));

    await sleep(400);

    expect(handlers.opens).toBe(1);
    expect(handlers.closes).toBe(0);
  });

  it("does not re-fire after a reschedule on the same instance", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const handlers = new CountingHandlers();
    const adapter = makeAdapter(handlers);

    await adapter.scheduleClose(ELECTION, new Date(Date.now() + 50));
    await sleep(200);
    expect(handlers.closes).toBe(1);

    // Re-arming after the action already fired must be a no-op.
    await adapter.scheduleClose(ELECTION, new Date(Date.now() + 50));
    await sleep(200);
    expect(handlers.closes).toBe(1);
  });

  it("cancels a pending trigger before it fires", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const handlers = new CountingHandlers();
    const adapter = makeAdapter(handlers);

    await adapter.scheduleOpen(ELECTION, new Date(Date.now() + 300));
    await adapter.cancel(ELECTION);

    await sleep(500);
    expect(handlers.opens).toBe(0);
  });

  it("writes the leader-lock key with a bounded TTL", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const handlers = new CountingHandlers();
    const adapter = makeAdapter(handlers);

    await adapter.scheduleOpen(ELECTION, new Date(Date.now() + 50));
    await sleep(300);

    const ttl = await client.pttl(`admin:scheduler:lock:${ELECTION}:open`);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(5_000);
  });
});
