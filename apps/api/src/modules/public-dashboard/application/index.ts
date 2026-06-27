/**
 * public-dashboard/application — use cases, consumed ports, and application
 * errors (Clean Architecture application layer).
 *
 * Pure TypeScript: depends only on this unit's `domain`, the foundation
 * `core/domain` primitives, and the shared-kernel port types
 * (`@election/shared-types`). No framework / IO imports (ESLint-enforced).
 *
 * Public surface (consumed by Wave-3/4 infrastructure + interface):
 *   - Use cases: GetDashboardResults, RefreshResultsProjection,
 *     SubscribeResultsStream (+ Request / Result / Deps types)
 *   - Consumed ports: ResultsQuerySourcePort, ResultsProjectionRepository,
 *     ResultsProjectionCache, ResultsStreamPublisher (+ ResultsStreamListener)
 *   - Application error: ResultsNotAvailableError (→ HTTP 404)
 */

// Use cases (+ Request / Result / Deps types).
export {
  GetDashboardResults,
  RefreshResultsProjection,
  SubscribeResultsStream,
} from "./use-cases";
export type {
  GetDashboardResultsRequest,
  GetDashboardResultsDeps,
  RefreshResultsProjectionRequest,
  RefreshResultsProjectionResult,
  RefreshResultsProjectionDeps,
  RefreshOutcome,
  SubscribeResultsStreamRequest,
  SubscribeResultsStreamResult,
  SubscribeResultsStreamDeps,
} from "./use-cases";

// Consumed ports (implemented by Wave-3/4 infrastructure).
export type {
  ResultsQuerySourcePort,
  ResultsProjectionRepository,
  ResultsProjectionCache,
  ResultsStreamPublisher,
  ResultsStreamListener,
} from "./ports";

// Application error (results not available — fail-closed 404).
export { ResultsNotAvailableError } from "./errors";
