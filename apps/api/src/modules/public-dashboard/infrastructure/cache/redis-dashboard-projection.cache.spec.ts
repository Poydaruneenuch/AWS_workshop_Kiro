/**
 * Behaviour tests — {@link RedisDashboardProjectionCache} over an in-memory
 * {@link CacheStore} fake (mirrors RedisCacheStore JSON + TTL semantics).
 *
 * Asserts the cache-aside contract the application relies on:
 *   - set → get round-trips the projection under `dashboard:results:{id}`;
 *   - get on a miss returns `null`;
 *   - set applies the ~5 min TTL safety-net (and honours a custom TTL);
 *   - invalidate drops the entry (next get misses) and is a safe no-op;
 *   - a structurally-invalid cached value is treated as a miss.
 *
 * Runs in the fast `unit` tier (no Docker / IO).
 */
import type {
  CacheSetOptions,
  CacheIncrOptions,
  CacheStore,
} from "@election/shared-types";
import { beforeEach, describe, expect, it } from "vitest";

import type { PublicResultsView } from "../../domain";
import {
  RedisDashboardProjectionCache,
  DEFAULT_DASHBOARD_CACHE_TTL_SECONDS,
  DASHBOARD_CACHE_PREFIX,
} from "./redis-dashboard-projection.cache";

/** Minimal in-memory CacheStore mirroring RedisCacheStore JSON + TTL behaviour. */
class InMemoryCacheStore implements CacheStore {
  readonly entries = new Map<string, { payload: string; expiresAt?: number }>();
  setCalls = 0;
  deleteCalls = 0;

  async get<T = string>(key: string): Promise<T | null> {
    const entry = this.entries.get(key);
    if (entry === undefined) {
      return null;
    }
    if (entry.expiresAt !== undefined && entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return null;
    }
    return JSON.parse(entry.payload) as T;
  }

  async set<T = string>(key: string, value: T, options?: CacheSetOptions): Promise<void> {
    this.setCalls += 1;
    const ttl = options?.ttlSeconds;
    this.entries.set(key, {
      payload: JSON.stringify(value),
      expiresAt: ttl !== undefined && ttl > 0 ? Date.now() + ttl * 1000 : undefined,
    });
  }

  async delete(key: string): Promise<void> {
    this.deleteCalls += 1;
    this.entries.delete(key);
  }

  async incr(_key: string, _options?: CacheIncrOptions): Promise<number> {
    throw new Error("not used");
  }

  ttlSecondsOf(key: string): number | undefined {
    const entry = this.entries.get(key);
    if (entry?.expiresAt === undefined) {
      return undefined;
    }
    return Math.round((entry.expiresAt - Date.now()) / 1000);
  }
}

const ELECTION_ID = "election-1";

const viewOf = (electionId = ELECTION_ID): PublicResultsView => ({
  electionId,
  governor: {
    candidates: [{ candidateId: "G1", number: 1, name: "ก", count: 1200 }],
    noVote: 50,
    turnout: 2050,
  },
  districts: [
    {
      districtCode: "BKK-01",
      candidates: [{ candidateId: "C1", number: 1, name: "ค", count: 300 }],
      noVote: 10,
    },
  ],
  verification: { merkleRoot: "abc123" },
  publishedAt: "2026-06-25T18:00:00.000Z",
  lastUpdatedAt: "2026-06-25T18:05:00.000Z",
});

describe("RedisDashboardProjectionCache", () => {
  let store: InMemoryCacheStore;
  let cache: RedisDashboardProjectionCache;

  beforeEach(() => {
    store = new InMemoryCacheStore();
    cache = new RedisDashboardProjectionCache(store);
  });

  it("round-trips a projection (set → get)", async () => {
    await cache.set(ELECTION_ID, viewOf());

    await expect(cache.get(ELECTION_ID)).resolves.toEqual(viewOf());
  });

  it("returns null on a miss", async () => {
    await expect(cache.get("missing")).resolves.toBeNull();
  });

  it("keys cached projections under dashboard:results:{electionId}", async () => {
    await cache.set(ELECTION_ID, viewOf());

    expect(store.entries.has(`${DASHBOARD_CACHE_PREFIX}${ELECTION_ID}`)).toBe(true);
  });

  it("applies the default ~5 min TTL on set", async () => {
    await cache.set(ELECTION_ID, viewOf());

    const ttl = store.ttlSecondsOf(`${DASHBOARD_CACHE_PREFIX}${ELECTION_ID}`);
    expect(DEFAULT_DASHBOARD_CACHE_TTL_SECONDS).toBe(300);
    expect(ttl).toBeGreaterThan(290);
    expect(ttl).toBeLessThanOrEqual(300);
  });

  it("honours a custom TTL", async () => {
    cache = new RedisDashboardProjectionCache(store, { ttlSeconds: 30 });
    await cache.set(ELECTION_ID, viewOf());

    const ttl = store.ttlSecondsOf(`${DASHBOARD_CACHE_PREFIX}${ELECTION_ID}`);
    expect(ttl).toBeGreaterThan(20);
    expect(ttl).toBeLessThanOrEqual(30);
  });

  it("invalidate drops the entry (next get misses) and is idempotent", async () => {
    await cache.set(ELECTION_ID, viewOf());

    await cache.invalidate(ELECTION_ID);
    expect(store.entries.has(`${DASHBOARD_CACHE_PREFIX}${ELECTION_ID}`)).toBe(false);
    await expect(cache.get(ELECTION_ID)).resolves.toBeNull();

    // Idempotent: invalidating again is a safe no-op.
    await expect(cache.invalidate(ELECTION_ID)).resolves.toBeUndefined();
  });

  it("treats a structurally invalid cached value as a miss", async () => {
    await store.set(`${DASHBOARD_CACHE_PREFIX}${ELECTION_ID}`, { bogus: true });

    await expect(cache.get(ELECTION_ID)).resolves.toBeNull();
  });
});
