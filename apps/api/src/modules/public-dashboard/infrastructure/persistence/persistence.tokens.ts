/**
 * Dependency-injection tokens for the public-dashboard persistence
 * infrastructure (`modules/public-dashboard/infrastructure/persistence`).
 *
 * The composition root (Phase 5) binds this token to the Prisma-backed adapter
 * so the application layer (GetDashboardResults / RefreshResultsProjection)
 * depends only on the abstract {@link ResultsProjectionRepository} port,
 * preserving the Clean Architecture dependency rule.
 *
 * Metadata-free `Symbol.for` token keeps DI robust under vitest/esbuild, which
 * do not emit the design-time type metadata Nest's class-token DI relies on
 * (mirrors the counting-results / vote-crypto token convention).
 */

/** Token bound to a `ResultsProjectionRepository` (PrismaDashboardProjectionRepository). */
export const DASHBOARD_PROJECTION_REPOSITORY = Symbol.for(
  "election.publicDashboard.projectionRepository",
);
