/**
 * Dependency-injection tokens for the public-dashboard cache infrastructure
 * (`modules/public-dashboard/infrastructure/cache`).
 *
 * The composition root (Phase 5) binds this token to the Redis-backed
 * cache-aside adapter so the application layer depends only on the abstract
 * {@link ResultsProjectionCache} port (Clean Architecture dependency rule).
 *
 * Metadata-free `Symbol.for` token keeps DI robust under vitest/esbuild
 * (mirrors the persistence token convention in this unit).
 */

/** Token bound to a `ResultsProjectionCache` (RedisDashboardProjectionCache). */
export const DASHBOARD_PROJECTION_CACHE = Symbol.for(
  "election.publicDashboard.projectionCache",
);
