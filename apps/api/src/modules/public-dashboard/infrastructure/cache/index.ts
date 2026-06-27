/**
 * public-dashboard/infrastructure/cache — barrel.
 *
 * Exposes the Redis-backed cache-aside adapter (implementing the application
 * {@link ResultsProjectionCache} port over the foundation CacheStore) and the
 * DI token the composition root (Phase 5) binds it to.
 *
 *   - RedisDashboardProjectionCache → ResultsProjectionCache
 *     (key `dashboard:results:{electionId}`; ~5 min TTL safety-net;
 *     get / set / invalidate)
 */
export {
  RedisDashboardProjectionCache,
  DEFAULT_DASHBOARD_CACHE_TTL_SECONDS,
  DASHBOARD_CACHE_PREFIX,
  type RedisDashboardProjectionCacheOptions,
} from "./redis-dashboard-projection.cache";
export { DASHBOARD_PROJECTION_CACHE } from "./cache.tokens";
