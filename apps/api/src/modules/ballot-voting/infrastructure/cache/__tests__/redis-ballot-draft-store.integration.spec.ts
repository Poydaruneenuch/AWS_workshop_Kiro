/**
 * Integration test (task 4.3) — {@link RedisBallotDraftStore} against a real
 * Redis started via Testcontainers, through the foundation {@link RedisCacheStore}.
 *
 * Verifies the D3-2 guarantees end-to-end: a draft round-trips (save→get) with
 * its per-ballot choices intact, a short TTL (~15 min) is applied under the
 * `bv:draft:{ballotSessionId}` key and the entry expires, and delete removes it.
 *
 * Vitest tier: integration project (matched by
 * `**\/infrastructure/**\/__tests__/**`), excluded from the unit tier — it
 * requires Docker, and skips gracefully when Docker is unavailable (mirrors
 * voter-registration's redis-eligibility-cache.integration.spec.ts).
 */
import { Redis } from "ioredis";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { RedisCacheStore } from "../../../../../core/infrastructure/cache/redis-cache.store";
import { BallotKind } from "../../../domain";
import type { BallotDraft } from "../../../application/ports";
import { DRAFT_KEY_PREFIX, RedisBallotDraftStore } from "../redis-ballot-draft-store";

const REDIS_PORT = 6379;
const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const SESSION_ID = "session-int-1";

const draftOf = (overrides: Partial<BallotDraft> = {}): BallotDraft => ({
  ballotSessionId: SESSION_ID,
  choices: [
    { kind: BallotKind.GOVERNOR, candidateIds: ["cand-gov-1"], noVote: false },
    { kind: BallotKind.COUNCIL, candidateIds: ["cand-c-1", "cand-c-2"], noVote: false },
  ],
  savedAt: "2026-06-25T03:00:00.000Z",
  ...overrides,
});

describe("RedisBallotDraftStore (integration)", () => {
  let container: StartedTestContainer | undefined;
  let client: Redis;
  let store: RedisCacheStore;
  let dockerAvailable = false;

  beforeAll(async () => {
    try {
      container = await new GenericContainer("redis:7")
        .withExposedPorts(REDIS_PORT)
        .start();
      client = new Redis({
        host: container.getHost(),
        port: container.getMappedPort(REDIS_PORT),
        maxRetriesPerRequest: 2,
      });
      store = new RedisCacheStore({ client });
      dockerAvailable = true;
    } catch (error) {
      console.warn("[skip] Docker/Redis unavailable for integration test:", error);
    }
  }, 120_000);

  afterAll(async () => {
    await client?.quit();
    await container?.stop();
  });

  afterEach(async () => {
    if (dockerAvailable) {
      await client.flushall();
    }
  });

  it("round-trips a draft (save → get) preserving choices", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const draftStore = new RedisBallotDraftStore(store);
    const draft = draftOf();
    await draftStore.save(draft);

    await expect(draftStore.get(SESSION_ID)).resolves.toEqual(draft);
  });

  it("returns null for an absent session", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const draftStore = new RedisBallotDraftStore(store);
    await expect(draftStore.get("missing")).resolves.toBeNull();
  });

  it("keys drafts under bv:draft:{ballotSessionId}", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const draftStore = new RedisBallotDraftStore(store);
    await draftStore.save(draftOf());

    expect(await client.exists(`${DRAFT_KEY_PREFIX}${SESSION_ID}`)).toBe(1);
  });

  it("applies a short TTL (~15 min) on save", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const draftStore = new RedisBallotDraftStore(store);
    await draftStore.save(draftOf());

    const ttl = await client.ttl(`${DRAFT_KEY_PREFIX}${SESSION_ID}`);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(900);
  });

  it("honours a custom short TTL and expires the draft", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const draftStore = new RedisBallotDraftStore(store, { ttlSeconds: 1 });
    await draftStore.save(draftOf());

    await expect(draftStore.get(SESSION_ID)).resolves.not.toBeNull();
    await sleep(1_500);
    await expect(draftStore.get(SESSION_ID)).resolves.toBeNull();
  });

  it("delete removes the draft (and is idempotent)", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const draftStore = new RedisBallotDraftStore(store);
    await draftStore.save(draftOf());

    await draftStore.delete(SESSION_ID);
    expect(await client.exists(`${DRAFT_KEY_PREFIX}${SESSION_ID}`)).toBe(0);
    await expect(draftStore.get(SESSION_ID)).resolves.toBeNull();

    // Idempotent: deleting again is a safe no-op.
    await expect(draftStore.delete(SESSION_ID)).resolves.toBeUndefined();
  });
});
