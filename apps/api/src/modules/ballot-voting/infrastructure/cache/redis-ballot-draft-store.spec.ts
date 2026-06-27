/**
 * Behaviour tests (task 4.1) — {@link RedisBallotDraftStore} over an in-memory
 * {@link CacheStore} fake. The fake captures the same JSON encode/decode + TTL
 * semantics as the foundation RedisCacheStore so these run in the fast unit
 * tier (no Docker). The Testcontainers Redis variant lives in
 * `__tests__/redis-ballot-draft-store.integration.spec.ts` (task 4.3).
 */
import type {
  CacheSetOptions,
  CacheIncrOptions,
  CacheStore,
} from "@election/shared-types";
import { beforeEach, describe, expect, it } from "vitest";

import { BallotKind } from "../../domain";
import type { BallotDraft } from "../../application/ports";
import {
  DEFAULT_DRAFT_TTL_SECONDS,
  DRAFT_KEY_PREFIX,
  RedisBallotDraftStore,
} from "./redis-ballot-draft-store";

/** Minimal in-memory CacheStore mirroring RedisCacheStore JSON + TTL behaviour. */
class InMemoryCacheStore implements CacheStore {
  /** key → { JSON payload, optional absolute expiry (ms epoch) }. */
  readonly entries = new Map<string, { payload: string; expiresAt?: number }>();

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

  /** Test helper: the stored TTL window (seconds) for a key, or undefined. */
  ttlSecondsOf(key: string): number | undefined {
    const entry = this.entries.get(key);
    if (entry?.expiresAt === undefined) {
      return undefined;
    }
    return Math.round((entry.expiresAt - Date.now()) / 1000);
  }
}

const SESSION_ID = "session-001";

const draftOf = (overrides: Partial<BallotDraft> = {}): BallotDraft => ({
  ballotSessionId: SESSION_ID,
  choices: [
    { kind: BallotKind.GOVERNOR, candidateIds: ["cand-gov-1"], noVote: false },
    { kind: BallotKind.COUNCIL, candidateIds: ["cand-c-1", "cand-c-2"], noVote: false },
  ],
  savedAt: "2026-06-25T03:00:00.000Z",
  ...overrides,
});

describe("RedisBallotDraftStore", () => {
  let cache: InMemoryCacheStore;
  let store: RedisBallotDraftStore;

  beforeEach(() => {
    cache = new InMemoryCacheStore();
    store = new RedisBallotDraftStore(cache);
  });

  it("round-trips a saved draft", async () => {
    const draft = draftOf();
    await store.save(draft);

    await expect(store.get(SESSION_ID)).resolves.toEqual(draft);
  });

  it("round-trips a no-vote (abstain) choice", async () => {
    const draft = draftOf({
      choices: [{ kind: BallotKind.GOVERNOR, candidateIds: [], noVote: true }],
    });
    await store.save(draft);

    await expect(store.get(SESSION_ID)).resolves.toEqual(draft);
  });

  it("returns null for an absent / never-saved session", async () => {
    await expect(store.get("missing")).resolves.toBeNull();
  });

  it("keys drafts under bv:draft:{ballotSessionId}", async () => {
    await store.save(draftOf());

    expect(cache.entries.has(`${DRAFT_KEY_PREFIX}${SESSION_ID}`)).toBe(true);
  });

  it("applies the default ~15 min TTL on save", async () => {
    await store.save(draftOf());

    const ttl = cache.ttlSecondsOf(`${DRAFT_KEY_PREFIX}${SESSION_ID}`);
    expect(DEFAULT_DRAFT_TTL_SECONDS).toBe(900);
    expect(ttl).toBeGreaterThan(890);
    expect(ttl).toBeLessThanOrEqual(900);
  });

  it("honours a custom TTL", async () => {
    store = new RedisBallotDraftStore(cache, { ttlSeconds: 60 });
    await store.save(draftOf());

    const ttl = cache.ttlSecondsOf(`${DRAFT_KEY_PREFIX}${SESSION_ID}`);
    expect(ttl).toBeGreaterThan(50);
    expect(ttl).toBeLessThanOrEqual(60);
  });

  it("save overwrites an existing draft (last write wins)", async () => {
    await store.save(draftOf());
    const updated = draftOf({
      choices: [{ kind: BallotKind.GOVERNOR, candidateIds: ["cand-gov-2"], noVote: false }],
      savedAt: "2026-06-25T03:05:00.000Z",
    });
    await store.save(updated);

    await expect(store.get(SESSION_ID)).resolves.toEqual(updated);
  });

  it("delete removes the draft", async () => {
    await store.save(draftOf());
    await store.delete(SESSION_ID);

    await expect(store.get(SESSION_ID)).resolves.toBeNull();
  });

  it("delete is idempotent (no-op when absent)", async () => {
    await expect(store.delete("missing")).resolves.toBeUndefined();
  });

  it("does not store the ballotSessionId in the payload (it is the key)", async () => {
    await store.save(draftOf());

    const raw = cache.entries.get(`${DRAFT_KEY_PREFIX}${SESSION_ID}`)?.payload;
    expect(raw).toBeDefined();
    const parsed = JSON.parse(raw as string) as Record<string, unknown>;
    expect(Object.keys(parsed).sort()).toEqual(["choices", "savedAt"]);
  });

  it("treats a structurally invalid stored value as absent", async () => {
    // Simulate a foreign/legacy writer putting a bad shape under the key.
    await cache.set(`${DRAFT_KEY_PREFIX}${SESSION_ID}`, { choices: "nope", savedAt: 5 });

    await expect(store.get(SESSION_ID)).resolves.toBeNull();
  });

  it("treats a stored choice with an unknown kind as absent", async () => {
    await cache.set(`${DRAFT_KEY_PREFIX}${SESSION_ID}`, {
      choices: [{ kind: "MAYOR", candidateIds: [], noVote: false }],
      savedAt: "2026-06-25T03:00:00.000Z",
    });

    await expect(store.get(SESSION_ID)).resolves.toBeNull();
  });
});
