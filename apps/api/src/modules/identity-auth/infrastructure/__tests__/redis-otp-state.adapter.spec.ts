/**
 * Unit tests for {@link RedisOtpStateAdapter} against an in-memory FakeRedis.
 *
 * Covers the data-model key pattern (`auth:otp:{otpRef}`), TTL derivation from
 * `expiresAt`, and the single-use consume guarantee (correctness.md P-IA2).
 * Heavy Redis integration (Testcontainers) is Phase 5.
 */

import { describe, expect, it } from "vitest";
import type { Clock } from "@election/shared-types";

import type { OtpChallengeState } from "../../application/ports";
import { RedisOtpStateAdapter } from "../redis-otp-state.adapter";
import { FakeRedis } from "./fake-redis";

const NOW_ISO = "2026-01-01T00:00:00.000Z";

/** Fixed {@link Clock} for deterministic TTL derivation. */
const fixedClock: Clock = {
  now: () => new Date(NOW_ISO),
  nowMs: () => Date.parse(NOW_ISO),
  nowIso: () => NOW_ISO,
};

function makeState(overrides: Partial<OtpChallengeState> = {}): OtpChallengeState {
  return {
    sessionId: "sess-1",
    subject: "sub-1",
    // 5 minutes after NOW.
    expiresAt: new Date(Date.parse(NOW_ISO) + 5 * 60 * 1000).toISOString(),
    channel: "sms",
    ...overrides,
  };
}

describe("RedisOtpStateAdapter", () => {
  it("stores challenge state under auth:otp:{otpRef} with a PX TTL derived from expiresAt", async () => {
    const redis = new FakeRedis();
    const adapter = new RedisOtpStateAdapter(redis.asRedis(), fixedClock);
    const state = makeState();

    await adapter.put("ref-1", state);

    const key = "auth:otp:ref-1";
    expect(redis.exists(key)).toBe(true);
    expect(JSON.parse(redis.peek(key) as string)).toEqual(state);

    const ttl = redis.ttls.get(key);
    expect(ttl?.unit).toBe("PX");
    expect(ttl?.value).toBe(5 * 60 * 1000);
  });

  it("get returns the stored state and null when absent", async () => {
    const redis = new FakeRedis();
    const adapter = new RedisOtpStateAdapter(redis.asRedis(), fixedClock);
    const state = makeState();

    expect(await adapter.get("missing")).toBeNull();

    await adapter.put("ref-1", state);
    expect(await adapter.get("ref-1")).toEqual(state);
  });

  it("consume returns the state once, then not_found (single-use, P-IA2)", async () => {
    const redis = new FakeRedis();
    const adapter = new RedisOtpStateAdapter(redis.asRedis(), fixedClock);
    const state = makeState();
    await adapter.put("ref-1", state);

    const first = await adapter.consume("ref-1");
    expect(first.status).toBe("consumed");
    if (first.status === "consumed") {
      expect(first.state).toEqual(state);
    }

    const second = await adapter.consume("ref-1");
    expect(second.status).toBe("not_found");
    // A subsequent get must also observe nothing active.
    expect(await adapter.get("ref-1")).toBeNull();
  });

  it("consume of an unknown ref yields not_found", async () => {
    const redis = new FakeRedis();
    const adapter = new RedisOtpStateAdapter(redis.asRedis(), fixedClock);

    expect((await adapter.consume("nope")).status).toBe("not_found");
  });

  it("floors the TTL to at least 1s for an already-expired challenge", async () => {
    const redis = new FakeRedis();
    const adapter = new RedisOtpStateAdapter(redis.asRedis(), fixedClock);

    await adapter.put("ref-past", makeState({ expiresAt: NOW_ISO }));

    expect(redis.ttls.get("auth:otp:ref-past")?.value).toBe(1_000);
  });
});
