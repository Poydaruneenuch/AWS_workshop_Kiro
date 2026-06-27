/**
 * RateLimitCounter — atomic fixed-window counter abstraction used by the
 * rate-limit guard (core/infrastructure/cache).
 *
 * Implemented by {@link RedisCacheStore} on top of a single atomic Redis round
 * trip so the increment and its window TTL cannot drift apart. Returning the
 * remaining TTL lets the guard emit an accurate `Retry-After` header.
 *
 * Pure type surface — no framework / IO imports.
 */

/** Outcome of registering a single hit against a rate-limit window. */
export interface RateLimitHit {
  /** Current count within the active window (the value after this hit). */
  readonly count: number;
  /** Seconds remaining until the window resets (>= 0). */
  readonly ttlSeconds: number;
}

/** Atomic fixed-window counter keyed per subject (per-IP / per-user). */
export interface RateLimitCounter {
  /**
   * Atomically increment the counter for `key`, applying `windowSeconds` as the
   * TTL on the first hit of a window. Returns the new count and the remaining
   * TTL for the window.
   */
  hit(key: string, windowSeconds: number): Promise<RateLimitHit>;
}
