/**
 * Application-layer contracts for the public dashboard results feature.
 *
 * This layer is framework- and transport-agnostic (Clean Architecture inner
 * layer): it declares WHAT the feature needs — domain-shaped types mirroring the
 * backend `PublicResultsView` (public-dashboard/domain/public-results-view.ts),
 * a `ResultsGateway` port, and a pure defensive parser for SSE frames — without
 * knowing HOW data is fetched. The `api/` adapter implements the port via the
 * typed API client; the `ui/` layer consumes them.
 *
 * Pure TypeScript: no React / Next / transport imports here.
 */

/** One candidate's public total within a race (whitelisted fields only). */
export interface PublicCandidateView {
  readonly candidateId: string;
  /** Ballot number (present only when known on the source). */
  readonly number?: number;
  /** Display name (present only when known on the source). */
  readonly name?: string;
  /** Decrypted vote total for this candidate. */
  readonly count: number;
}

/** Citywide GOVERNOR (ผู้ว่าฯ) public result + turnout / no-vote. */
export interface PublicGovernorView {
  readonly candidates: readonly PublicCandidateView[];
  readonly noVote: number;
  readonly turnout: number;
}

/** A single district's COUNCIL (สก.) public result. */
export interface PublicDistrictView {
  readonly districtCode: string;
  readonly candidates: readonly PublicCandidateView[];
  readonly noVote: number;
}

/** Universal-verifiability reference exposed publicly (Merkle root only). */
export interface PublicVerificationView {
  readonly merkleRoot: string;
}

/** Identity-free public projection of a published election count (US-022). */
export interface PublicResultsView {
  readonly electionId: string;
  readonly governor: PublicGovernorView;
  readonly districts: readonly PublicDistrictView[];
  readonly verification: PublicVerificationView;
  /** When the results were published (ISO-8601), if known. */
  readonly publishedAt?: string;
  /** When this projection was last refreshed (ISO-8601). */
  readonly lastUpdatedAt: string;
}

/**
 * Discriminated result state used across the feature.
 *  - `published`: a public snapshot is available.
 *  - `pending`:   results are not published yet (fail-closed 404 → ยังไม่ประกาศผล).
 */
export type ResultsState =
  | { readonly status: "published"; readonly view: PublicResultsView }
  | { readonly status: "pending" };

/**
 * Port the application layer depends on. The concrete implementation lives in
 * `features/dashboard-results/api` and uses the typed API client. A 404
 * (results not published) is mapped to `{ status: "pending" }` — never an error.
 */
export interface ResultsGateway {
  getResults(electionId: string, signal?: AbortSignal): Promise<ResultsState>;
}

/** Narrowing guard: does an arbitrary value structurally look like a view? */
function looksLikePublicResultsView(value: unknown): value is PublicResultsView {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.electionId === "string" &&
    typeof v.governor === "object" &&
    v.governor !== null &&
    Array.isArray(v.districts)
  );
}

/**
 * Defensively extract a {@link PublicResultsView} from a raw SSE frame.
 *
 * Because of the foundation envelope interceptor + Nest SSE serialization, the
 * inner view can arrive wrapped in several shapes, e.g.
 *   - `{"data":{"type":"results","data":<view>},"meta":{…}}`  (envelope + MessageEvent)
 *   - `{"type":"results","data":<view>}`                       (raw MessageEvent)
 *   - `<view>`                                                 (bare view)
 * and `heartbeat` frames (`{"type":"heartbeat","data":{"ts":…}}`) must be ignored.
 *
 * This walks `.data` wrappers up to a few levels, ignoring heartbeat frames, and
 * returns the first thing that structurally matches a view, else `null`. Pure.
 */
export function parsePublicResultsView(raw: unknown): PublicResultsView | null {
  let candidate: unknown = raw;

  if (typeof candidate === "string") {
    try {
      candidate = JSON.parse(candidate);
    } catch {
      return null;
    }
  }

  for (let depth = 0; depth < 6 && candidate !== null && candidate !== undefined; depth += 1) {
    if (looksLikePublicResultsView(candidate)) {
      return candidate;
    }
    if (typeof candidate !== "object") {
      break;
    }
    const obj = candidate as Record<string, unknown>;
    // Explicitly drop heartbeat frames — they carry no view.
    if (obj.type === "heartbeat") {
      return null;
    }
    if ("data" in obj) {
      candidate = obj.data;
      continue;
    }
    break;
  }

  return null;
}
