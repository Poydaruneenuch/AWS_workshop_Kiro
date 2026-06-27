/**
 * Dependency-injection tokens for the public-dashboard cross-unit consumer
 * bindings (`modules/public-dashboard/infrastructure/bindings`).
 *
 * The binding implements public-dashboard's CONSUMED {@link ResultsQuerySourcePort}
 * by delegating to counting-results' provided `RESULTS_QUERY_PORT`. The
 * composition root (Phase 5) binds this symbol and aliases the application-layer
 * port token to it (`useExisting`), so public-dashboard's use cases keep
 * depending only on the abstract port (Clean Architecture dependency rule).
 *
 * Metadata-free `Symbol.for` token keeps DI robust under vitest/esbuild
 * (mirrors the counting-results bindings token convention).
 */

/** Token bound to the public-dashboard `ResultsQuerySourcePort` binding. */
export const RESULTS_QUERY_SOURCE = Symbol.for(
  "election.publicDashboard.resultsQuerySource",
);
