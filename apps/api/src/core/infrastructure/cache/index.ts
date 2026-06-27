/**
 * Cache infrastructure adapters (core/infrastructure/cache).
 *
 * Redis-backed implementation of the CacheStore port plus the per-IP / per-user
 * rate-limit guard (429 + Retry-After). Wire via `CacheModule.forRoot()`.
 */
export {
  RedisCacheStore,
  type RedisCacheStoreOptions,
} from "./redis-cache.store";
export {
  CacheModule,
  type CacheModuleOptions,
} from "./cache.module";
export { RateLimitGuard } from "./rate-limit.guard";
export { RateLimit, RATE_LIMIT_METADATA } from "./rate-limit.decorator";
export {
  DEFAULT_RATE_LIMIT_OPTIONS,
  type RateLimitOptions,
} from "./rate-limit.options";
export type { RateLimitCounter, RateLimitHit } from "./rate-limit.counter";
export {
  CACHE_STORE,
  RATE_LIMIT_COUNTER,
  RATE_LIMIT_OPTIONS,
  REDIS_CLIENT,
} from "./cache.tokens";
