/**
 * voter-registration cache infrastructure
 * (`modules/voter-registration/infrastructure/cache`).
 *
 * Short-TTL, non-PII Redis cache of eligibility results (US-001, D3-2 / PDPA),
 * backed by the foundation `CacheStore`. Wire at the composition root via the
 * {@link ELIGIBILITY_CACHE} token.
 */
export {
  RedisEligibilityCache,
  DEFAULT_ELIGIBILITY_TTL_SECONDS,
  ELIGIBILITY_KEY_PREFIX,
  type RedisEligibilityCacheOptions,
} from "./redis-eligibility-cache";
export { ELIGIBILITY_CACHE } from "./cache.tokens";
