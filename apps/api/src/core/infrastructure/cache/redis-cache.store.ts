/**
 * RedisCacheStore — Redis (ioredis) adapter (infrastructure layer).
 *
 * Implements the {@link CacheStore} port (canonical contract in
 * `@election/shared-types`) for cache / session / rate-limit use cases, plus the
 * {@link RateLimitCounter} abstraction the rate-limit guard depends on. This is
 * an outbound adapter — IO is allowed here (the domain/application layers stay
 * pure and depend only on the port).
 *
 * On any backend failure the adapter raises `DependencyUnavailableError`
 * (cf. cache-store.ts port doc, api-spec.md → 503 DEPENDENCY_UNAVAILABLE).
 *
 * Values are JSON-encoded on write and decoded on read so callers can store
 * structured payloads; rate-limit counters use raw integer INCR semantics.
 */
import { Redis, type RedisOptions } from "ioredis";

import type { CacheStore, CacheSetOptions, CacheIncrOptions } from "@election/shared-types";

import { DependencyUnavailableError } from "../../domain/app-error";
import type { RateLimitCounter, RateLimitHit } from "./rate-limit.counter";

/**
 * Atomic INCR + first-hit EXPIRE, returning the new count and the remaining
 * TTL in one round trip. KEYS[1] = counter key, ARGV[1] = window (seconds).
 */
const HIT_LUA = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('TTL', KEYS[1])
return { count, ttl }
`;

/** Atomic INCR that applies a TTL only on the first increment of the window. */
const INCR_WITH_TTL_LUA = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('EXPIRE', KEYS[1], ARGV[1])
end
return count
`;

/** Construction options for {@link RedisCacheStore}. */
export interface RedisCacheStoreOptions {
  /** Redis connection string (e.g. `redis://localhost:6379`). */
  url?: string;
  /**
   * Pre-configured ioredis client. Primarily for testing / shared lifecycle.
   * When provided, `url` and `redisOptions` are ignored.
   */
  client?: Redis;
  /** Extra ioredis options merged when constructing a client internally. */
  redisOptions?: RedisOptions;
}

export class RedisCacheStore implements CacheStore, RateLimitCounter {
  private readonly redis: Redis;
  /** Whether this instance owns the client lifecycle (created internally). */
  private readonly ownsClient: boolean;

  constructor(options: RedisCacheStoreOptions = {}) {
    if (options.client) {
      this.redis = options.client;
      this.ownsClient = false;
    } else {
      const redisOptions: RedisOptions = {
        // Fail fast and surface errors rather than buffering indefinitely.
        maxRetriesPerRequest: 2,
        ...options.redisOptions,
      };
      this.redis = options.url
        ? new Redis(options.url, redisOptions)
        : new Redis(redisOptions);
      this.ownsClient = true;
    }
  }

  async get<T = string>(key: string): Promise<T | null> {
    const raw = await this.run(() => this.redis.get(key), "get", key);
    if (raw === null) {
      return null;
    }
    return this.decode<T>(raw);
  }

  async set<T = string>(
    key: string,
    value: T,
    options?: CacheSetOptions,
  ): Promise<void> {
    const payload = JSON.stringify(value);
    const ttl = options?.ttlSeconds;
    await this.run(
      () =>
        ttl !== undefined && ttl > 0
          ? this.redis.set(key, payload, "EX", ttl)
          : this.redis.set(key, payload),
      "set",
      key,
    );
  }

  async delete(key: string): Promise<void> {
    await this.run(() => this.redis.del(key), "delete", key);
  }

  async incr(key: string, options?: CacheIncrOptions): Promise<number> {
    const ttl = options?.ttlSeconds;
    if (ttl !== undefined && ttl > 0) {
      const result = await this.run(
        () => this.redis.eval(INCR_WITH_TTL_LUA, 1, key, String(ttl)),
        "incr",
        key,
      );
      return Number(result);
    }
    return this.run(() => this.redis.incr(key), "incr", key);
  }

  /**
   * {@link RateLimitCounter.hit} — atomic fixed-window increment that returns
   * the new count and the window's remaining TTL.
   */
  async hit(key: string, windowSeconds: number): Promise<RateLimitHit> {
    const window = Math.max(1, Math.floor(windowSeconds));
    const result = (await this.run(
      () => this.redis.eval(HIT_LUA, 1, key, String(window)),
      "hit",
      key,
    )) as [number | string, number | string];

    const count = Number(result[0]);
    const ttl = Number(result[1]);
    return { count, ttlSeconds: ttl < 0 ? window : ttl };
  }

  /** Close the connection when this instance owns the client. */
  async close(): Promise<void> {
    if (this.ownsClient) {
      await this.redis.quit();
    }
  }

  private decode<T>(raw: string): T {
    try {
      return JSON.parse(raw) as T;
    } catch {
      // Tolerate values written outside this adapter (e.g. raw counters).
      return raw as unknown as T;
    }
  }

  /** Run a Redis operation, mapping any backend failure to a port error. */
  private async run<R>(
    op: () => Promise<R>,
    operation: string,
    key: string,
  ): Promise<R> {
    try {
      return await op();
    } catch (cause) {
      throw new DependencyUnavailableError(
        `Redis ${operation} failed for key "${key}"`,
        { cause },
      );
    }
  }
}
