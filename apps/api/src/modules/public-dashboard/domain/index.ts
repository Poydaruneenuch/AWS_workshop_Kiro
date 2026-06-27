/**
 * public-dashboard/domain — public results read-model (Clean Architecture
 * innermost layer). Pure TypeScript: no framework / IO imports.
 *
 * public-dashboard is a read-side / consumer unit (US-022): it does not own the
 * count (counting-results does). Its domain holds the "public publication"
 * business rule — projecting a published-results source into an identity-free
 * public snapshot and enforcing the secrecy whitelist.
 *
 * Public surface (consumed by Wave-2 application use cases —
 * RefreshResultsProjection / GetDashboardResults):
 *   - PublicResultsView (+ Public{Candidate,Governor,District,Verification}View):
 *     the identity-free public snapshot served over the API (P-PD1 / P-PD2).
 *   - PublishedResultsSource (+ Source{Candidate,Governor,District}Result,
 *     SourceVerification): the structural INPUT contract, compatible with
 *     counting-results `PublishedResultsView` (supplied by the Wave-2 port).
 *   - PublicResultsProjector: pure service mapping source → public view with an
 *     explicit identity-free whitelist (guarantees P-PD2).
 *   - PUBLIC_WHITELIST / BANNED_FIELDS: the whitelist + banned-field constants
 *     (single source of truth for the secrecy property).
 */

// Value object — public snapshot
export type {
  PublicResultsView,
  PublicCandidateView,
  PublicGovernorView,
  PublicDistrictView,
  PublicVerificationView,
} from "./public-results-view";

// Source contract — projection input (compatible with counting-results view)
export type {
  PublishedResultsSource,
  SourceCandidateResult,
  SourceGovernorResult,
  SourceDistrictResult,
  SourceVerification,
} from "./published-results-source";

// Pure domain service
export {
  PublicResultsProjector,
  PUBLIC_WHITELIST,
  BANNED_FIELDS,
} from "./services";
export type { ProjectResultsOptions } from "./services";
