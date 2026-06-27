/**
 * Public dashboard results feature — public surface (US-022).
 *
 * Frontend Clean Architecture convention (mirrors `features/health`):
 *   ui/          → React components (presentation)
 *   application/ → domain-shaped types + ports + the SSE stream hook (no transport)
 *   api/         → adapters implementing the ports via the typed API client
 *
 * Only re-export what pages should consume.
 */
export { ResultsLive } from "./ui/results-live";
export { ResultsView } from "./ui/results-view";
export { ResultsPending } from "./ui/results-pending";
export {
  serverResultsGateway,
  resultsGateway,
  createResultsGateway,
} from "./api/results.adapter";
export {
  parsePublicResultsView,
  type PublicResultsView,
  type PublicCandidateView,
  type PublicGovernorView,
  type PublicDistrictView,
  type PublicVerificationView,
  type ResultsState,
  type ResultsGateway,
} from "./application/results.types";
export {
  useResultsStream,
  type ResultsStreamState,
  type StreamPhase,
} from "./application/use-results-stream";
