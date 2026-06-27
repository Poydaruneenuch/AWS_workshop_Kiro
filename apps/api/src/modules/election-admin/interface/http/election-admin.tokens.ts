/**
 * Dependency-injection tokens for the election-admin interface layer
 * (`modules/election-admin/interface/http`).
 *
 * Kept here (rather than in the module file) so the controllers can `@Inject`
 * them without importing the composition root — avoiding a controller ↔ module
 * import cycle. The module (task 5.3) binds each symbol:
 *   - {@link ELECTION_REPOSITORY}    → PrismaElectionRepository (ElectionRepositoryPort)
 *   - {@link ELECTION_CONFIG_QUERY}  → ElectionConfigQuery (provided cross-unit port)
 *   - {@link MONITOR_STREAM_OPTIONS} → SSE poll-interval tuning
 *
 * Using metadata-free symbol tokens keeps DI robust under vitest/esbuild, which
 * do not emit the design-time type metadata Nest's class-token DI relies on.
 */

/** Token bound to the `ElectionRepositoryPort` impl (PrismaElectionRepository). */
export const ELECTION_REPOSITORY = Symbol.for("election.admin.electionRepository");

/**
 * Token bound to the provided sync `ElectionConfigQueryPort` impl
 * (ElectionConfigQuery) — exported for ballot-voting / counting-results.
 */
export const ELECTION_CONFIG_QUERY = Symbol.for("election.admin.electionConfigQuery");

/** Token bound to the {@link MonitorStreamOptions} for the SSE stream. */
export const MONITOR_STREAM_OPTIONS = Symbol.for("election.admin.monitorStreamOptions");

/** Tuning for the `GET /monitor/stream` SSE push. */
export interface MonitorStreamOptions {
  /** Interval between monitor-snapshot pushes, in milliseconds (default 2000). */
  readonly intervalMs: number;
}

/** Default SSE push cadence. */
export const DEFAULT_MONITOR_STREAM_OPTIONS: MonitorStreamOptions = {
  intervalMs: 2000,
};
