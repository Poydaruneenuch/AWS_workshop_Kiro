/**
 * CacheStore port — cache / rate-limit / session store (implemented by a Redis
 * adapter, task 10.x; D3-6). Pure TypeScript — no framework / IO imports.
 * Adapters throw `DependencyUnavailableError` when Redis is unavailable.
 */

/** Options for {@link CacheStore.set}. */
export interface CacheSetOptions {
  /** Time-to-live in seconds. Omit for no expiry. */
  readonly ttlSeconds?: number;
}

/** Options for {@link CacheStore.incr}. */
export interface CacheIncrOptions {
  /** Sets/refreshes a TTL (seconds) on the counter — useful for rate limiting. */
  readonly ttlSeconds?: number;
}

/** Key/value cache with atomic counters. */
export interface CacheStore {
  /** Reads a value, or `null` when the key is absent/expired. */
  get<T = string>(key: string): Promise<T | null>;
  /** Writes a value with an optional TTL. */
  set<T = string>(key: string, value: T, options?: CacheSetOptions): Promise<void>;
  /** Deletes a key (no-op if absent). */
  delete(key: string): Promise<void>;
  /** Atomically increments an integer counter and returns the new value. */
  incr(key: string, options?: CacheIncrOptions): Promise<number>;
}
