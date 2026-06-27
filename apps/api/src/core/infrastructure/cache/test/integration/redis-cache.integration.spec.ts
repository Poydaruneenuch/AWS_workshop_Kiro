/**
 * Integration test (task 10.2) — RedisCacheStore + RateLimitGuard against a real
 * Redis instance started via Testcontainers.
 *
 * Verifies cache get/set/ttl semantics and rate-limit counting/expiry, plus the
 * guard's 429 + Retry-After behaviour. Uses `testcontainers` GenericContainer
 * with `redis:7` (no dedicated Redis testcontainer module is declared).
 *
 * Vitest tier: integration project (matched by `**\/test/integration/**`),
 * excluded from the unit tier — it requires Docker.
 */
import {
  HttpException,
  HttpStatus,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Redis } from "ioredis";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { RateLimitGuard } from "../../rate-limit.guard";
import type { RateLimitOptions } from "../../rate-limit.options";
import { RedisCacheStore } from "../../redis-cache.store";

const REDIS_PORT = 6379;
const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** Build a minimal ExecutionContext for guard tests. */
function makeContext(
  request: Record<string, unknown>,
  response: Record<string, unknown>,
): ExecutionContext {
  const handler = (): void => undefined;
  class FakeController {}
  return {
    switchToHttp: () => ({
      getRequest: <T>() => request as T,
      getResponse: <T>() => response as T,
      getNext: <T>() => undefined as T,
    }),
    getHandler: () => handler,
    getClass: () => FakeController,
  } as unknown as ExecutionContext;
}

describe("RedisCacheStore + RateLimitGuard (integration)", () => {
  let container: StartedTestContainer;
  let client: Redis;
  let store: RedisCacheStore;

  beforeAll(async () => {
    container = await new GenericContainer("redis:7")
      .withExposedPorts(REDIS_PORT)
      .start();

    client = new Redis({
      host: container.getHost(),
      port: container.getMappedPort(REDIS_PORT),
      maxRetriesPerRequest: 2,
    });

    store = new RedisCacheStore({ client });
  }, 120_000);

  afterAll(async () => {
    await client?.quit();
    await container?.stop();
  });

  afterEach(async () => {
    await client.flushall();
  });

  describe("cache get/set", () => {
    it("round-trips a structured value", async () => {
      await store.set("session:abc", { role: "EC_ADMIN", sub: "oidc-1" });

      await expect(
        store.get<{ role: string; sub: string }>("session:abc"),
      ).resolves.toEqual({ role: "EC_ADMIN", sub: "oidc-1" });
    });

    it("returns null for a missing key", async () => {
      await expect(store.get("does-not-exist")).resolves.toBeNull();
    });

    it("deletes a key", async () => {
      await store.set("k", "v");
      await store.delete("k");

      await expect(store.get("k")).resolves.toBeNull();
    });
  });

  describe("ttl", () => {
    it("applies a TTL on set", async () => {
      await store.set("ttl:key", "v", { ttlSeconds: 30 });

      const ttl = await client.ttl("ttl:key");
      expect(ttl).toBeGreaterThan(0);
      expect(ttl).toBeLessThanOrEqual(30);
    });

    it("expires a value after its TTL elapses", async () => {
      await store.set("ttl:short", "v", { ttlSeconds: 1 });

      await expect(store.get("ttl:short")).resolves.toBe("v");
      await sleep(1_500);
      await expect(store.get("ttl:short")).resolves.toBeNull();
    });
  });

  describe("incr", () => {
    it("atomically increments a counter", async () => {
      await expect(store.incr("counter")).resolves.toBe(1);
      await expect(store.incr("counter")).resolves.toBe(2);
      await expect(store.incr("counter")).resolves.toBe(3);
    });

    it("sets a TTL only on the first increment of a window", async () => {
      await store.incr("win", { ttlSeconds: 30 });
      const firstTtl = await client.ttl("win");
      expect(firstTtl).toBeGreaterThan(0);

      await store.incr("win", { ttlSeconds: 30 });
      // TTL keeps counting down from the first hit (not refreshed).
      const secondTtl = await client.ttl("win");
      expect(secondTtl).toBeGreaterThan(0);
      expect(secondTtl).toBeLessThanOrEqual(firstTtl);
    });
  });

  describe("rate-limit counter (hit)", () => {
    it("counts hits within a window and reports remaining TTL", async () => {
      const first = await store.hit("rl:ip:1.2.3.4", 60);
      expect(first.count).toBe(1);
      expect(first.ttlSeconds).toBeGreaterThan(0);
      expect(first.ttlSeconds).toBeLessThanOrEqual(60);

      const second = await store.hit("rl:ip:1.2.3.4", 60);
      expect(second.count).toBe(2);
    });

    it("resets the counter after the window expires", async () => {
      const a = await store.hit("rl:expiry", 1);
      const b = await store.hit("rl:expiry", 1);
      expect(a.count).toBe(1);
      expect(b.count).toBe(2);

      await sleep(1_500);

      const afterExpiry = await store.hit("rl:expiry", 1);
      expect(afterExpiry.count).toBe(1);
    });
  });

  describe("RateLimitGuard", () => {
    const options: RateLimitOptions = {
      limit: 3,
      windowSeconds: 60,
      keyPrefix: "guard",
      perIp: true,
      perUser: false,
    };

    it("allows requests up to the limit then responds 429 with Retry-After", async () => {
      const guard = new RateLimitGuard(new Reflector(), store, options);
      const request = { ip: "203.0.113.7" };
      const headers: Record<string, string> = {};
      const response = {
        header: (name: string, value: string) => {
          headers[name] = value;
        },
      };
      const ctx = makeContext(request, response);

      // First `limit` requests pass.
      for (let i = 0; i < options.limit; i += 1) {
        await expect(guard.canActivate(ctx)).resolves.toBe(true);
      }

      // The next request is rejected with HTTP 429.
      let thrown: unknown;
      try {
        await guard.canActivate(ctx);
      } catch (error) {
        thrown = error;
      }

      expect(thrown).toBeInstanceOf(HttpException);
      expect((thrown as HttpException).getStatus()).toBe(
        HttpStatus.TOO_MANY_REQUESTS,
      );
      expect(headers["Retry-After"]).toBeDefined();
      expect(Number(headers["Retry-After"])).toBeGreaterThan(0);
    });

    it("scopes counters per IP — a different IP is not limited", async () => {
      const guard = new RateLimitGuard(new Reflector(), store, options);
      const headers: Record<string, string> = {};
      const response = {
        header: (name: string, value: string) => {
          headers[name] = value;
        },
      };

      // Exhaust the limit for one IP.
      const ctxA = makeContext({ ip: "198.51.100.1" }, response);
      for (let i = 0; i < options.limit; i += 1) {
        await guard.canActivate(ctxA);
      }
      await expect(guard.canActivate(ctxA)).rejects.toBeInstanceOf(
        HttpException,
      );

      // A different IP starts fresh.
      const ctxB = makeContext({ ip: "198.51.100.2" }, response);
      await expect(guard.canActivate(ctxB)).resolves.toBe(true);
    });
  });
});
