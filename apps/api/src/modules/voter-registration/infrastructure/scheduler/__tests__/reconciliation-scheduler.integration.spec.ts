/**
 * Integration test (task 4.3) — {@link ReconciliationScheduler} leader-lock
 * against a real Redis started via Testcontainers.
 *
 * Verifies the single-run guarantee from design Risk #2 (D3-5): when several
 * scheduler instances (simulating a multi-instance modular monolith) each fire
 * a tick for the same instant, only the instance that acquires the Redis
 * leader-lock runs the {@link ReconcilePendingVotes} trigger; the others
 * observe the lock miss and stand down. Also checks the lock key carries a
 * bounded TTL and that a free lock lets a later tick run again.
 *
 * Vitest tier: integration project (matched by
 * `**\/infrastructure/**\/__tests__/**`), excluded from the unit tier — it
 * requires Docker, and skips gracefully when Docker is unavailable.
 */
import { Redis } from "ioredis";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import {
  DEFAULT_RECONCILE_LOCK_KEY,
  ReconciliationScheduler,
  type ReconcileTrigger,
} from "../reconciliation-scheduler";

const REDIS_PORT = 6379;

/** Counting trigger shared across instances. */
class CountingTrigger implements ReconcileTrigger {
  runs = 0;
  async reconcile(): Promise<void> {
    this.runs += 1;
  }
}

describe("ReconciliationScheduler leader-lock (integration)", () => {
  let container: StartedTestContainer | undefined;
  let client: Redis;
  let dockerAvailable = false;
  const schedulers: ReconciliationScheduler[] = [];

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
    while (schedulers.length > 0) {
      schedulers.pop()?.stop();
    }
    if (dockerAvailable) {
      await client.flushall();
    }
  });

  function makeScheduler(trigger: ReconcileTrigger): ReconciliationScheduler {
    // A long lock TTL keeps the critical section held for the duration of the
    // concurrent-tick race so the lock acquisition is the sole gatekeeper.
    const scheduler = new ReconciliationScheduler({
      redis: client,
      trigger,
      options: { lockTtlMs: 5_000 },
    });
    schedulers.push(scheduler);
    return scheduler;
  }

  it("runs the reconcile trigger on exactly one instance per instant", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const trigger = new CountingTrigger();

    // Three instances all tick for the same instant.
    const instances = [
      makeScheduler(trigger),
      makeScheduler(trigger),
      makeScheduler(trigger),
    ];
    const results = await Promise.all(instances.map((s) => s.tick()));

    // Exactly one instance acquired the lock and ran.
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(trigger.runs).toBe(1);
  });

  it("writes the leader-lock key with a bounded TTL while held", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    // A trigger that lingers so we can observe the lock mid-run.
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const slowTrigger: ReconcileTrigger = {
      reconcile: () => gate,
    };
    const scheduler = makeScheduler(slowTrigger);

    const tickPromise = scheduler.tick();
    // Give the tick a moment to acquire the lock before it awaits the gate.
    await new Promise((resolve) => setTimeout(resolve, 100));

    const ttl = await client.pttl(DEFAULT_RECONCILE_LOCK_KEY);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(5_000);

    release?.();
    await tickPromise;
  });

  it("releases the lock after a run so a later tick can run again", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const trigger = new CountingTrigger();
    const scheduler = makeScheduler(trigger);

    expect(await scheduler.tick()).toBe(true);
    // Lock released (compare-and-delete) → the key is gone after the run.
    expect(await client.exists(DEFAULT_RECONCILE_LOCK_KEY)).toBe(0);

    expect(await scheduler.tick()).toBe(true);
    expect(trigger.runs).toBe(2);
  });

  it("stands down when another holder already owns the lock", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    // Pre-seed the lock as if another instance held it (long TTL).
    await client.set(DEFAULT_RECONCILE_LOCK_KEY, "other-instance", "PX", 5_000);

    const trigger = new CountingTrigger();
    const scheduler = makeScheduler(trigger);

    expect(await scheduler.tick()).toBe(false);
    expect(trigger.runs).toBe(0);
    // The foreign lock is untouched (compare-and-delete only deletes our token).
    expect(await client.get(DEFAULT_RECONCILE_LOCK_KEY)).toBe("other-instance");
  });
});
