/**
 * public-dashboard cross-unit consumer bindings
 * (`modules/public-dashboard/infrastructure/bindings`).
 *
 * Implements public-dashboard's CONSUMED {@link ResultsQuerySourcePort} by
 * delegating to counting-results' provided `ResultsQueryPort` (US-022.3):
 *   - CountingResultsQueryBinding → ResultsQuerySourcePort (counting-results
 *     RESULTS_QUERY_PORT; pass-through PublishedResultsView as the structural
 *     PublishedResultsSource via a defensive copy)
 *
 * Wire at the composition root (Phase 5) via {@link RESULTS_QUERY_SOURCE},
 * aliasing the application-layer port token to it (`useExisting`) so the use
 * cases keep depending only on the abstract port.
 */
export {
  CountingResultsQueryBinding,
  type UpstreamResultsQueryPort,
  type UpstreamPublishedResultsView,
  type UpstreamGovernor,
  type UpstreamDistrict,
  type UpstreamCandidate,
  type UpstreamVerification,
} from "./counting-results-query.binding";
export { RESULTS_QUERY_SOURCE } from "./bindings.tokens";
