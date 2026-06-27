/**
 * ResultsProjectionCache (CONSUMED) — the cache-aside tier in front of the
 * durable {@link ResultsProjectionRepository} (D3-6). A Wave-3/4 infrastructure
 * adapter (`RedisDashboardProjectionCache`) implements it over the foundation
 * CacheStore (TTL + invalidate-on-publish).
 *
 * Semantics:
 *   - `get`        — cache hit returns the projection, miss returns `null`.
 *   - `set`        — warms / overwrites the cached projection for an election.
 *   - `invalidate` — drops the cached projection (on refresh) so the next read
 *                    re-warms from the durable store.
 *
 * Caches ONLY the identity-free {@link PublicResultsView}. Pure TypeScript — no
 * framework / IO imports.
 */
import type { PublicResultsView } from "../../domain";

/** Cache-aside tier for the public results projection (US-022.1, D3-6). */
export interface ResultsProjectionCache {
  /** Returns the cached projection for `electionId`, or `null` on a miss. */
  get(electionId: string): Promise<PublicResultsView | null>;

  /** Warms / overwrites the cached projection for `electionId`. */
  set(electionId: string, view: PublicResultsView): Promise<void>;

  /** Drops the cached projection for `electionId` (next read re-warms). */
  invalidate(electionId: string): Promise<void>;
}
