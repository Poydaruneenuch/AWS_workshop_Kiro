/**
 * Interface-layer DI tokens + options for the public-dashboard HTTP surface
 * (`modules/public-dashboard/interface/http`).
 *
 * The SSE endpoint needs a tunable heartbeat cadence, injected as a small value
 * object so the controller stays free of magic numbers and tests can override
 * it — mirrors election-admin's `MONITOR_STREAM_OPTIONS` convention. The
 * `results` endpoint's CDN Cache-Control header (D3-6) is a static literal on
 * the controller ({@link DashboardController}).
 *
 * Metadata-free `Symbol.for` token keeps DI robust under vitest/esbuild
 * (mirrors the infrastructure token convention in this unit).
 */

/** Token bound to the {@link DashboardStreamOptions} value object. */
export const DASHBOARD_STREAM_OPTIONS = Symbol.for(
  "election.publicDashboard.streamOptions",
);

/** Tunable options for the dashboard SSE endpoint. */
export interface DashboardStreamOptions {
  /** Heartbeat cadence for the SSE stream, in milliseconds (idle-timeout guard). */
  readonly heartbeatMs: number;
}

/** Default dashboard stream options (15s heartbeat). */
export const DEFAULT_DASHBOARD_STREAM_OPTIONS: DashboardStreamOptions = {
  heartbeatMs: 15_000,
};
