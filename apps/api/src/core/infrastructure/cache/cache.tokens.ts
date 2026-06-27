/**
 * Dependency-injection tokens for the cache infrastructure (core/infrastructure/cache).
 *
 * Use these symbols as NestJS provider tokens so application/interface code can
 * depend on the abstract contracts (the `CacheStore` port, the rate-limit
 * counter) without importing the concrete Redis adapter — preserving the Clean
 * Architecture dependency rule.
 */

/** Token bound to a `CacheStore` implementation (RedisCacheStore). */
export const CACHE_STORE = Symbol("CACHE_STORE");

/** Token bound to a {@link RateLimitCounter} implementation (RedisCacheStore). */
export const RATE_LIMIT_COUNTER = Symbol("RATE_LIMIT_COUNTER");

/** Token bound to the default {@link RateLimitOptions} for the rate-limit guard. */
export const RATE_LIMIT_OPTIONS = Symbol("RATE_LIMIT_OPTIONS");

/** Token bound to the underlying ioredis client (advanced use / lifecycle). */
export const REDIS_CLIENT = Symbol("REDIS_CLIENT");
