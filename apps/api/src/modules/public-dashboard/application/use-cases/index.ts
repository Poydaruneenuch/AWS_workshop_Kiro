/**
 * Barrel for public-dashboard application use cases (+ their Request / Result /
 * Deps types). Pure TypeScript — no framework / IO imports.
 *
 *   - GetDashboardResults    (US-022.1) — cache-aside read, fail-closed 404
 *   - RefreshResultsProjection (US-022.3) — idempotent source → projection refresh
 *   - SubscribeResultsStream (US-022.1/3) — snapshot + SSE subscription
 */
export { GetDashboardResults } from "./get-dashboard-results";
export type {
  GetDashboardResultsRequest,
  GetDashboardResultsDeps,
} from "./get-dashboard-results";

export { RefreshResultsProjection } from "./refresh-results-projection";
export type {
  RefreshResultsProjectionRequest,
  RefreshResultsProjectionResult,
  RefreshResultsProjectionDeps,
  RefreshOutcome,
} from "./refresh-results-projection";

export { SubscribeResultsStream } from "./subscribe-results-stream";
export type {
  SubscribeResultsStreamRequest,
  SubscribeResultsStreamResult,
  SubscribeResultsStreamDeps,
} from "./subscribe-results-stream";
