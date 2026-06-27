/**
 * Rate-limit configuration types (core/infrastructure/cache).
 *
 * `RateLimitOptions` is the effective per-route policy resolved by the guard
 * from (a) the `@RateLimit()` decorator metadata, falling back to (b) the
 * module-level default bound to `RATE_LIMIT_OPTIONS`.
 */

/** A rate-limit policy: at most `limit` requests per `windowSeconds`. */
export interface RateLimitOptions {
  /** Maximum number of requests allowed within the window. */
  readonly limit: number;
  /** Window length in seconds (fixed window). */
  readonly windowSeconds: number;
  /**
   * Namespace prefix for the Redis keys. Lets distinct routes/policies keep
   * independent counters. Defaults to `"rl"`.
   */
  readonly keyPrefix?: string;
  /** Apply a per-IP counter. Defaults to `true`. */
  readonly perIp?: boolean;
  /**
   * Apply a per-user counter when an authenticated subject is present on the
   * request. Defaults to `true`. No-op for anonymous requests.
   */
  readonly perUser?: boolean;
}

/** Conservative default policy used when no other configuration is supplied. */
export const DEFAULT_RATE_LIMIT_OPTIONS: RateLimitOptions = {
  limit: 100,
  windowSeconds: 60,
  keyPrefix: "rl",
  perIp: true,
  perUser: true,
};
