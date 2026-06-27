/**
 * Integration test (task 4.3) — {@link RedisEligibilityCache} against a real
 * Redis started via Testcontainers, through the foundation {@link RedisCacheStore}.
 *
 * Verifies the D3-2 / PDPA guarantees: a short TTL is applied, only the non-PII
 * payload (eligible + districtCode, or the ineligibility reasons) is stored
 * under the `vr:eligibility:{nationalIdHash}` key — never the raw national id or
 * any PII — and the round-trip preserves the discriminated union.
 *
 * Vitest tier: integration project (matched by
 * `**\/infrastructure/**\/__tests__/**`), excluded from the unit tier — it
 * requires Docker, and skips gracefully when Docker is unavailable.
 */
import { Redis } from "ioredis";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { RedisCacheStore } from "../../../../../core/infrastructure/cache/redis-cache.store";
import {
  ELIGIBILITY_KEY_PREFIX,
  RedisEligibilityCache,
} from "../redis-eligibility-cache";

const REDIS_PORT = 6379;
const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

// A salted hash stand-in (never a raw national id).
const HASH = "a".repeat(64);

describe("RedisEligibilityCache (integration)", () => {
  let container: StartedTestContainer | undefined;
  let client: Redis;
  let store: RedisCacheStore;
  let dockerAvailable = false;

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
      store = new RedisCacheStore({ client });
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
    if (dockerAvailable) {
      await client.flushall();
    }
  });

  it("round-trips an eligible (non-PII) result", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const cache = new RedisEligibilityCache(store);
    await cache.set(HASH, { eligible: true, voterId: "voter-int-1", districtCode: "BKK-05" });

    await expect(cache.get(HASH)).resolves.toEqual({
      eligible: true,
      voterId: "voter-int-1",
      districtCode: "BKK-05",
    });
  });

  it("round-trips an ineligible result with reasons", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const cache = new RedisEligibilityCache(store);
    await cache.set(HASH, { eligible: false, reasons: ["UNDERAGE", "RIGHTS_REVOKED"] });

    await expect(cache.get(HASH)).resolves.toEqual({
      eligible: false,
      reasons: ["UNDERAGE", "RIGHTS_REVOKED"],
    });
  });

  it("returns null for an absent key", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const cache = new RedisEligibilityCache(store);
    await expect(cache.get("missing")).resolves.toBeNull();
  });

  it("keys by nationalIdHash under the vr:eligibility prefix", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const cache = new RedisEligibilityCache(store);
    await cache.set(HASH, { eligible: true, voterId: "voter-int-1", districtCode: "BKK-01" });

    const key = `${ELIGIBILITY_KEY_PREFIX}${HASH}`;
    expect(await client.exists(key)).toBe(1);

    // PDPA: the stored payload carries ONLY the non-PII decision (voterId is an
    // opaque system id, not personal data — and is never the raw national id).
    const raw = await client.get(key);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw as string) as Record<string, unknown>;
    expect(Object.keys(parsed).sort()).toEqual(["districtCode", "eligible", "voterId"]);
    expect(JSON.stringify(parsed)).not.toContain(HASH);
  });

  it("applies a short TTL (~10 min) on set", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const cache = new RedisEligibilityCache(store);
    await cache.set(HASH, { eligible: true, voterId: "voter-int-1", districtCode: "BKK-01" });

    const ttl = await client.ttl(`${ELIGIBILITY_KEY_PREFIX}${HASH}`);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(600);
  });

  it("honours a custom short TTL and expires the entry", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const cache = new RedisEligibilityCache(store, { ttlSeconds: 1 });
    await cache.set(HASH, { eligible: true, voterId: "voter-int-1", districtCode: "BKK-01" });

    await expect(cache.get(HASH)).resolves.not.toBeNull();
    await sleep(1_500);
    await expect(cache.get(HASH)).resolves.toBeNull();
  });
});
