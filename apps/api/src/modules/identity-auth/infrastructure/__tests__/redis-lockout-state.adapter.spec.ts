/**
 * Unit tests for {@link RedisLockoutStateAdapter} against an in-memory FakeRedis.
 *
 * Covers the data-model keys (`auth:lockout:{subject}` + companion lock window),
 * atomic INCR with a windowed TTL, and the monotonic `lock` guarantee
 * (correctness.md P-IA1 — an existing later window is never relaxed). Heavy
 * Redis integration (Testcontainers) is Phase 5.
 */

import { describe, expect, it } from "vitest";
import type { Clock } from "@election/shared-types";

import { RedisLockoutStateAdapter } from "../redis-lockout-state.adapter";
import { FakeRedis } from "./fake-redis";

const NOW_ISO = "2026-01-01T00:00:00.000Z";
const NOW_MS = Date.parse(NOW_ISO);

const fixedClock: Clock = {
  now: () => new Date(NOW_ISO),
  nowMs: () => NOW_MS,
  nowIso: () => NOW_ISO,
};

describe("RedisLockoutStateAdapter", () => {
  it("read returns a zeroed snapshot when nothing is stored", async () => {
    const redis = new FakeRedis();
    const adapter = new RedisLockoutStateAdapter(redis.asRedis(), fixedClock);

    expect(await adapter.read("sub-1")).toEqual({ attemptCount: 0, lockedUntil: null });
  });

  it("increment bumps the counter and anchors the window TTL on the first failure", async () => {
    const redis = new FakeRedis();
    const adapter = new RedisLockoutStateAdapter(redis.asRedis(), fixedClock, {
      windowSeconds: 900,
    });

    const first = await adapter.increment("sub-1");
    expect(first).toEqual({ attemptCount: 1, lockedUntil: null });
    expect(redis.ttls.get("auth:lockout:sub-1")).toEqual({ unit: "EX", value: 900 });

    // Second failure increments without re-anchoring the window.
    redis.ttls.delete("auth:lockout:sub-1");
    const second = await adapter.increment("sub-1");
    expect(second.attemptCount).toBe(2);
    expect(redis.ttls.has("auth:lockout:sub-1")).toBe(false);
  });

  it("read reflects the counter and an active lock window", async () => {
    const redis = new FakeRedis();
    const adapter = new RedisLockoutStateAdapter(redis.asRedis(), fixedClock);

    await adapter.increment("sub-1");
    const lockedUntil = new Date(NOW_MS + 15 * 60 * 1000).toISOString();
    await adapter.lock("sub-1", lockedUntil);

    expect(await adapter.read("sub-1")).toEqual({ attemptCount: 1, lockedUntil });
  });

  it("lock persists lockedUntil with a PX TTL until the window lifts", async () => {
    const redis = new FakeRedis();
    const adapter = new RedisLockoutStateAdapter(redis.asRedis(), fixedClock);
    const lockedUntil = new Date(NOW_MS + 15 * 60 * 1000).toISOString();

    await adapter.lock("sub-1", lockedUntil);

    expect(redis.peek("auth:lockout:sub-1:until")).toBe(lockedUntil);
    expect(redis.ttls.get("auth:lockout:sub-1:until")).toEqual({
      unit: "PX",
      value: 15 * 60 * 1000,
    });
  });

  it("is monotonic: a later lock extends, an earlier lock never relaxes (P-IA1)", async () => {
    const redis = new FakeRedis();
    const adapter = new RedisLockoutStateAdapter(redis.asRedis(), fixedClock);

    const later = new Date(NOW_MS + 30 * 60 * 1000).toISOString();
    const earlier = new Date(NOW_MS + 5 * 60 * 1000).toISOString();

    await adapter.lock("sub-1", later);
    await adapter.lock("sub-1", earlier);
    expect(redis.peek("auth:lockout:sub-1:until")).toBe(later);

    const evenLater = new Date(NOW_MS + 60 * 60 * 1000).toISOString();
    await adapter.lock("sub-1", evenLater);
    expect(redis.peek("auth:lockout:sub-1:until")).toBe(evenLater);
  });

  it("ignores a lock window already in the past", async () => {
    const redis = new FakeRedis();
    const adapter = new RedisLockoutStateAdapter(redis.asRedis(), fixedClock);

    await adapter.lock("sub-1", new Date(NOW_MS - 1000).toISOString());

    expect(redis.exists("auth:lockout:sub-1:until")).toBe(false);
  });
});
