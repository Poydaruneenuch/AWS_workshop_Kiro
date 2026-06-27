/**
 * Integration test (task 4.3) — {@link VoteSubmittedEventHandler} idempotency
 * against a real Redis-backed {@link RedisProcessedEventRegistry} started via
 * Testcontainers, driven through the foundation {@link EventEmitter2EventBus}.
 *
 * Verifies the D3-9 guarantees:
 *   - replaying the same `crypto.vote.submitted` event (same `voteToken`) —
 *     even across a fresh handler instance, simulating a restart / second
 *     instance sharing the durable registry — invokes MarkVoteCast exactly once;
 *   - the handler is **no-op safe** before vote-crypto emits identity: an event
 *     without `voterId` / `electionId` (the canonical `{ voteToken, occurredAt }`
 *     payload) never calls MarkVoteCast and is NOT marked processed, so a later
 *     full delivery can still act;
 *   - the processed marker is keyed by the opaque `voteToken` (never PII) under
 *     the `vr:processed:vote-submitted:` prefix.
 *
 * Vitest tier: integration project (matched by
 * `**\/infrastructure/**\/__tests__/**`), excluded from the unit tier — it
 * requires Docker, and skips gracefully when Docker is unavailable.
 */
import { Redis } from "ioredis";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import type {
  EventBus,
} from "@election/shared-types";

import { ok, type AppError, type Result } from "../../../../../core/domain";
import { EventEmitter2EventBus } from "../../../../../core/infrastructure/messaging";
import { VoteChannel, VoteCastState } from "../../../domain";
import type {
  MarkVoteCastRequest,
  MarkVoteCastResult,
} from "../../../application";
import {
  PROCESSED_KEY_PREFIX,
  RedisProcessedEventRegistry,
} from "../redis-processed-event-registry";
import {
  VOTE_SUBMITTED_EVENT,
  VoteSubmittedEventHandler,
  type MarkVoteCastInvoker,
} from "../vote-submitted-event-handler";

const REDIS_PORT = 6379;

const VOTER_ID = "11111111-1111-4111-8111-111111111111";
const ELECTION_ID = "22222222-2222-4222-8222-222222222222";

/** Counting MarkVoteCast invoker that records every request it receives. */
class CountingInvoker implements MarkVoteCastInvoker {
  readonly requests: MarkVoteCastRequest[] = [];
  async execute(
    request: MarkVoteCastRequest,
  ): Promise<Result<MarkVoteCastResult, AppError>> {
    this.requests.push(request);
    return ok({
      voterId: request.voterId,
      electionId: request.electionId,
      state: VoteCastState.CONFIRMED,
      channel: request.channel ?? VoteChannel.ONLINE,
      idempotent: false,
    });
  }
}

/** Builds a `crypto.vote.submitted` envelope; identity fields are optional. */
type VoteSubmittedEnvelope = Parameters<VoteSubmittedEventHandler["handle"]>[0];

function makeEvent(
  voteToken: string | undefined,
  identity?: { voterId?: string; electionId?: string },
): VoteSubmittedEnvelope {
  return {
    eventId: globalThis.crypto.randomUUID(),
    eventName: VOTE_SUBMITTED_EVENT,
    version: 1,
    occurredAt: "2026-01-01T00:00:00.000Z",
    aggregateId: voteToken ?? "unknown",
    aggregateType: "Vote",
    payload: {
      ...(voteToken !== undefined ? { voteToken } : {}),
      ...(identity?.voterId !== undefined ? { voterId: identity.voterId } : {}),
      ...(identity?.electionId !== undefined
        ? { electionId: identity.electionId }
        : {}),
    },
  };
}

describe("VoteSubmittedEventHandler idempotency (integration)", () => {
  let container: StartedTestContainer | undefined;
  let client: Redis;
  let dockerAvailable = false;
  const handlers: VoteSubmittedEventHandler[] = [];
  let bus: EventBus;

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
    while (handlers.length > 0) {
      handlers.pop()?.stop();
    }
    if (dockerAvailable) {
      await client.flushall();
    }
  });

  function makeHandler(invoker: MarkVoteCastInvoker): VoteSubmittedEventHandler {
    bus = new EventEmitter2EventBus();
    const handler = new VoteSubmittedEventHandler({
      eventBus: bus,
      markVoteCast: invoker,
      processed: new RedisProcessedEventRegistry(client),
    });
    handlers.push(handler);
    return handler;
  }

  it("invokes MarkVoteCast once when the same voteToken is replayed", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const invoker = new CountingInvoker();
    const handler = makeHandler(invoker);
    const voteToken = "vote-token-abc";

    const first = await handler.handle(
      makeEvent(voteToken, { voterId: VOTER_ID, electionId: ELECTION_ID }),
    );
    const second = await handler.handle(
      makeEvent(voteToken, { voterId: VOTER_ID, electionId: ELECTION_ID }),
    );

    expect(first).toBe(true);
    expect(second).toBe(false); // deduped by the durable registry
    expect(invoker.requests).toHaveLength(1);
    expect(invoker.requests[0]).toMatchObject({
      voterId: VOTER_ID,
      electionId: ELECTION_ID,
      voteToken,
      channel: VoteChannel.ONLINE,
    });
  });

  it("dedupes across a fresh handler instance sharing the durable registry", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const invoker = new CountingInvoker();
    const voteToken = "vote-token-restart";

    const first = makeHandler(invoker);
    await first.handle(
      makeEvent(voteToken, { voterId: VOTER_ID, electionId: ELECTION_ID }),
    );

    // Simulate a restart / second instance: new handler, same Redis registry.
    const second = makeHandler(invoker);
    const replay = await second.handle(
      makeEvent(voteToken, { voterId: VOTER_ID, electionId: ELECTION_ID }),
    );

    expect(replay).toBe(false);
    expect(invoker.requests).toHaveLength(1);
  });

  it("is a no-op (and does not mark processed) when identity data is absent", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const invoker = new CountingInvoker();
    const handler = makeHandler(invoker);
    const voteToken = "vote-token-noidentity";

    // Canonical forward-compatible payload: voteToken only, no voter/election.
    const result = await handler.handle(makeEvent(voteToken));

    expect(result).toBe(false);
    expect(invoker.requests).toHaveLength(0);
    // NOT marked processed → a later full delivery can still act.
    expect(await client.exists(`${PROCESSED_KEY_PREFIX}${voteToken}`)).toBe(0);

    // A subsequent full delivery for the same token now records the cast.
    const full = await handler.handle(
      makeEvent(voteToken, { voterId: VOTER_ID, electionId: ELECTION_ID }),
    );
    expect(full).toBe(true);
    expect(invoker.requests).toHaveLength(1);
    expect(await client.exists(`${PROCESSED_KEY_PREFIX}${voteToken}`)).toBe(1);
  });

  it("is a no-op for an event without a voteToken", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const invoker = new CountingInvoker();
    const handler = makeHandler(invoker);

    const result = await handler.handle(
      makeEvent(undefined, { voterId: VOTER_ID, electionId: ELECTION_ID }),
    );

    expect(result).toBe(false);
    expect(invoker.requests).toHaveLength(0);
  });

  it("marks the processed key by opaque voteToken under the vr:processed prefix", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const invoker = new CountingInvoker();
    const handler = makeHandler(invoker);
    const voteToken = "vote-token-keyed";

    await handler.handle(
      makeEvent(voteToken, { voterId: VOTER_ID, electionId: ELECTION_ID }),
    );

    const key = `${PROCESSED_KEY_PREFIX}${voteToken}`;
    expect(await client.exists(key)).toBe(1);
    // The marker carries no PII — just the opaque token in the key.
    expect(key).not.toContain(VOTER_ID);
    expect(key).not.toContain(ELECTION_ID);
    const ttl = await client.ttl(key);
    expect(ttl).toBeGreaterThan(0);
  });

  it("delivers end-to-end through the EventBus subscription", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const invoker = new CountingInvoker();
    const handler = makeHandler(invoker);
    handler.start();

    await bus.publish(
      makeEvent("vote-token-bus", { voterId: VOTER_ID, electionId: ELECTION_ID }),
    );

    expect(invoker.requests).toHaveLength(1);
  });
});
