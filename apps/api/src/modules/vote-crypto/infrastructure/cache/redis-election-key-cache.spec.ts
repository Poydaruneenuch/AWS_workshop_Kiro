/**
 * Behaviour tests (Wave 5, task 5.3) — {@link CachingElectionKeyProvider} over
 * an in-memory {@link CacheStore} fake + a recording inner provider.
 *
 * Asserts the cache-aside contract:
 *   - miss → delegates to the inner provider AND stores the result (with TTL);
 *   - hit  → returns the cached view WITHOUT delegating again;
 *   - the stored entry uses the `vc:election-key:{electionId}` key + ~10 min TTL;
 *   - a `null` (no key yet) is not cached, so a later publish is picked up.
 *
 * Runs in the fast unit tier (no Docker / IO).
 */
import type {
  CacheSetOptions,
  CacheIncrOptions,
  CacheStore,
} from "@election/shared-types";
import { beforeEach, describe, expect, it } from "vitest";

import type {
  ElectionKeyProviderPort,
  ElectionPublicKeyView,
} from "../../application";
import {
  CachingElectionKeyProvider,
  DEFAULT_ELECTION_KEY_TTL_SECONDS,
  ELECTION_KEY_CACHE_PREFIX,
} from "./redis-election-key-cache";

/** Minimal in-memory CacheStore mirroring RedisCacheStore JSON + TTL behaviour. */
class InMemoryCacheStore implements CacheStore {
  readonly entries = new Map<string, { payload: string; expiresAt?: number }>();
  setCalls = 0;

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

/** Recording inner provider returning a configurable view + counting reads. */
class RecordingInnerProvider implements ElectionKeyProviderPort {
  reads = 0;

  constructor(private view: ElectionPublicKeyView | null) {}

  async getElectionPublicKey(electionId: string): Promise<ElectionPublicKeyView | null> {
    this.reads += 1;
    if (this.view === null) {
      return null;
    }
    return { ...this.view, electionId };
  }

  publish(view: ElectionPublicKeyView): void {
    this.view = view;
  }
}

const ELECTION_ID = "election-1";

const viewOf = (electionId = ELECTION_ID): ElectionPublicKeyView => ({
  electionId,
  publicKeyHex: "02abcdef",
  scheme: "exponential-elgamal",
  curve: "secp256k1",
});

describe("CachingElectionKeyProvider", () => {
  let cache: InMemoryCacheStore;
  let inner: RecordingInnerProvider;
  let provider: CachingElectionKeyProvider;

  beforeEach(() => {
    cache = new InMemoryCacheStore();
    inner = new RecordingInnerProvider(viewOf());
    provider = new CachingElectionKeyProvider(inner, cache);
  });

  it("on a miss, delegates to the inner provider and stores the result", async () => {
    const result = await provider.getElectionPublicKey(ELECTION_ID);

    expect(result).toEqual(viewOf());
    expect(inner.reads).toBe(1);
    expect(cache.entries.has(`${ELECTION_KEY_CACHE_PREFIX}${ELECTION_ID}`)).toBe(true);
  });

  it("on a hit, returns the cached view without delegating again", async () => {
    await provider.getElectionPublicKey(ELECTION_ID); // populate
    const second = await provider.getElectionPublicKey(ELECTION_ID);

    expect(second).toEqual(viewOf());
    expect(inner.reads).toBe(1); // not re-delegated
    expect(cache.setCalls).toBe(1); // not re-stored
  });

  it("keys cached views under vc:election-key:{electionId}", async () => {
    await provider.getElectionPublicKey(ELECTION_ID);

    expect(cache.entries.has(`${ELECTION_KEY_CACHE_PREFIX}${ELECTION_ID}`)).toBe(true);
  });

  it("applies the default ~10 min TTL on store", async () => {
    await provider.getElectionPublicKey(ELECTION_ID);

    const ttl = cache.ttlSecondsOf(`${ELECTION_KEY_CACHE_PREFIX}${ELECTION_ID}`);
    expect(DEFAULT_ELECTION_KEY_TTL_SECONDS).toBe(600);
    expect(ttl).toBeGreaterThan(590);
    expect(ttl).toBeLessThanOrEqual(600);
  });

  it("honours a custom TTL", async () => {
    provider = new CachingElectionKeyProvider(inner, cache, { ttlSeconds: 30 });
    await provider.getElectionPublicKey(ELECTION_ID);

    const ttl = cache.ttlSecondsOf(`${ELECTION_KEY_CACHE_PREFIX}${ELECTION_ID}`);
    expect(ttl).toBeGreaterThan(20);
    expect(ttl).toBeLessThanOrEqual(30);
  });

  it("does not cache a null (no key yet) and picks up a later publish", async () => {
    inner = new RecordingInnerProvider(null);
    provider = new CachingElectionKeyProvider(inner, cache);

    await expect(provider.getElectionPublicKey(ELECTION_ID)).resolves.toBeNull();
    expect(cache.entries.size).toBe(0);

    inner.publish(viewOf());
    await expect(provider.getElectionPublicKey(ELECTION_ID)).resolves.toEqual(viewOf());
    expect(inner.reads).toBe(2); // delegated again (null was not cached)
  });

  it("treats a structurally invalid cached value as a miss", async () => {
    await cache.set(`${ELECTION_KEY_CACHE_PREFIX}${ELECTION_ID}`, { bogus: true });

    const result = await provider.getElectionPublicKey(ELECTION_ID);

    expect(result).toEqual(viewOf());
    expect(inner.reads).toBe(1); // fell back to inner despite a present (bad) entry
  });
});
