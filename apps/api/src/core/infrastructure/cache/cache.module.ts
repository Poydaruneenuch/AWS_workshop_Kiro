/**
 * CacheModule — composition root for cache + rate limiting (core/infrastructure/cache).
 *
 * Wires the Redis adapter to the abstract contracts so application/interface
 * code depends only on tokens:
 *   - CACHE_STORE          → RedisCacheStore (CacheStore port)
 *   - RATE_LIMIT_COUNTER   → RedisCacheStore (RateLimitCounter)
 *   - RATE_LIMIT_OPTIONS   → default policy for the guard
 *   - RateLimitGuard       → per-IP / per-user fixed-window guard (429 + Retry-After)
 *
 * Register with `CacheModule.forRoot({ redisUrl })` at the application root
 * (e.g. from `@election/config` REDIS_URL). The module is `@Global()` so the
 * cache store and guard are injectable across feature modules.
 */
import {
  Global,
  Module,
  type DynamicModule,
  type Provider,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Redis } from "ioredis";

import {
  CACHE_STORE,
  RATE_LIMIT_COUNTER,
  RATE_LIMIT_OPTIONS,
  REDIS_CLIENT,
} from "./cache.tokens";
import { RateLimitGuard } from "./rate-limit.guard";
import {
  DEFAULT_RATE_LIMIT_OPTIONS,
  type RateLimitOptions,
} from "./rate-limit.options";
import { RedisCacheStore } from "./redis-cache.store";

/** Options for {@link CacheModule.forRoot}. */
export interface CacheModuleOptions {
  /** Redis connection string (e.g. from `@election/config` REDIS_URL). */
  redisUrl?: string;
  /**
   * Pre-built ioredis client (advanced / testing). When provided, `redisUrl`
   * is ignored and the module does not own the client lifecycle.
   */
  redisClient?: Redis;
  /** Default rate-limit policy applied when a route has no `@RateLimit()`. */
  rateLimit?: RateLimitOptions;
}

@Global()
@Module({})
export class CacheModule {
  static forRoot(options: CacheModuleOptions = {}): DynamicModule {
    const storeProvider: Provider = {
      provide: CACHE_STORE,
      useFactory: () =>
        new RedisCacheStore(
          options.redisClient
            ? { client: options.redisClient }
            : { url: options.redisUrl },
        ),
    };

    // The same adapter instance backs both the cache port and the counter.
    const counterProvider: Provider = {
      provide: RATE_LIMIT_COUNTER,
      useExisting: CACHE_STORE,
    };

    const clientProvider: Provider = {
      provide: REDIS_CLIENT,
      useExisting: CACHE_STORE,
    };

    const optionsProvider: Provider = {
      provide: RATE_LIMIT_OPTIONS,
      useValue: options.rateLimit ?? DEFAULT_RATE_LIMIT_OPTIONS,
    };

    return {
      module: CacheModule,
      providers: [
        storeProvider,
        counterProvider,
        clientProvider,
        optionsProvider,
        Reflector,
        RateLimitGuard,
      ],
      exports: [
        CACHE_STORE,
        RATE_LIMIT_COUNTER,
        RATE_LIMIT_OPTIONS,
        RateLimitGuard,
      ],
    };
  }
}
