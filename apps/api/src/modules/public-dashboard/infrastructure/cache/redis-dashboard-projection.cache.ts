/**
 * RedisDashboardProjectionCache — the cache-aside tier in front of the durable
 * {@link ResultsProjectionRepository} (D3-6), implementing the application
 * {@link ResultsProjectionCache} port over the foundation {@link CacheStore}
 * (Redis). It caches the projected, identity-free {@link PublicResultsView}
 * under `dashboard:results:{electionId}` with a medium TTL safety-net (~5 min)
 * so the high-traffic public read path does not hit Postgres on every request;
 * a `counting.results.published` refresh warms / invalidates the entry so it
 * never serves stale data for long.
 *
 * Backed by the foundation `CacheStore` (JSON encode/decode +
 * `DependencyUnavailableError` mapping inherited) rather than a raw Redis
 * client — mirrors vote-crypto's `CachingElectionKeyProvider` and
 * ballot-voting's `RedisBallotDraftStore`. A structurally-invalid cached entry
 * (written by an older / foreign writer) is treated as a miss so the caller
 * falls back to the durable store.
 *
 * Outbound adapter — framework / IO is allowed here; the application layer
 * depends only on the {@link ResultsProjectionCache} interface.
 */
import type { CacheStore } from "@election/shared-types";

import type { ResultsProjectionCache } from "../../application";
import type { PublicResultsView } from "../../domain";

/** Default projection cache TTL in seconds (~5 minutes — safety net, D3-6). */
export const DEFAULT_DASHBOARD_CACHE_TTL_SECONDS = 300;

/** Redis key prefix for cached dashboard projections. */
export const DASHBOARD_CACHE_PREFIX = "dashboard:results:";

/** Construction options for {@link RedisDashboardProjectionCache}. */
export interface RedisDashboardProjectionCacheOptions {
  /** TTL applied to cached projections, in seconds (default 300 = 5 min). */
  readonly ttlSeconds?: number;
  /** Key prefix (default `dashboard:results:`). */
  readonly keyPrefix?: string;
}

export class RedisDashboardProjectionCache implements ResultsProjectionCache {
  private readonly ttlSeconds: number;
  private readonly keyPrefix: string;

  constructor(
    private readonly cache: CacheStore,
    options: RedisDashboardProjectionCacheOptions = {},
  ) {
    this.ttlSeconds = options.ttlSeconds ?? DEFAULT_DASHBOARD_CACHE_TTL_SECONDS;
    this.keyPrefix = options.keyPrefix ?? DASHBOARD_CACHE_PREFIX;
  }

  /** Returns the cached projection for `electionId`, or `null` on a miss. */
  async get(electionId: string): Promise<PublicResultsView | null> {
    const cached = await this.cache.get<PublicResultsView>(this.keyOf(electionId));
    if (cached !== null && this.isValidView(cached)) {
      return cached;
    }
    return null;
  }

  /** Warms / overwrites the cached projection for `electionId` under the TTL. */
  async set(electionId: string, view: PublicResultsView): Promise<void> {
    await this.cache.set<PublicResultsView>(this.keyOf(electionId), view, {
      ttlSeconds: this.ttlSeconds,
    });
  }

  /** Drops the cached projection for `electionId` (next read re-warms). */
  async invalidate(electionId: string): Promise<void> {
    await this.cache.delete(this.keyOf(electionId));
  }

  /** Builds the namespaced Redis key for an election's projection. */
  private keyOf(electionId: string): string {
    return `${this.keyPrefix}${electionId}`;
  }

  /**
   * Validates a cached value still matches the projection shape, tolerating an
   * entry written by an older / foreign writer: an unparseable entry is treated
   * as a miss so the caller falls back to the durable store.
   */
  private isValidView(value: unknown): value is PublicResultsView {
    if (typeof value !== "object" || value === null) {
      return false;
    }
    const view = value as Record<string, unknown>;
    return (
      typeof view.electionId === "string" &&
      typeof view.lastUpdatedAt === "string" &&
      typeof view.governor === "object" &&
      view.governor !== null &&
      Array.isArray(view.districts) &&
      typeof view.verification === "object" &&
      view.verification !== null
    );
  }
}
