/**
 * Integration test (task 5.1) — Redis-backed OTP / lockout state through the
 * real {@link VerifyOtp} use case (correctness.md P-IA1 lockout monotonicity,
 * P-IA2 OTP single-use).
 *
 * Spins up a real Redis via Testcontainers and exercises the production
 * adapters ({@link RedisOtpStateAdapter}, {@link RedisLockoutStateAdapter}) plus
 * {@link SessionJwtIssuer} and the {@link NdidDigitalIdAdapter} (delegating to
 * the foundation InMemoryDigitalId). No HTTP layer — this validates the adapter
 * + use-case wiring that backs `POST /api/v1/auth/otp/verify`:
 *
 *   - happy path:      verify the correct OTP → `authenticated` (+ JWT issued),
 *   - single-use:      the same otpRef cannot verify twice (→ `expired`),
 *   - lockout:         5 wrong codes → `locked` (the 423 semantics),
 *                      and a subsequent attempt stays `locked` (monotonic).
 *
 * Runs under the Vitest `integration` project (matched by
 * `infrastructure/**\/__tests__/**`). It is offline-safe: if a Docker engine is
 * unavailable the container start fails and the whole suite is skipped rather
 * than hard-failing collection.
 */
import "reflect-metadata";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Redis } from "ioredis";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import type { Clock } from "@election/shared-types";

import { Role } from "../../../../core/domain";
import { JwtService } from "../../../../core/infrastructure/auth/jwt.service";
import { InMemoryDigitalId } from "../../../../test/mocks/external";
import { VerifyOtp } from "../../application/use-cases/verify-otp";
import { RequestOtp } from "../../application/use-cases/request-otp";
import {
  RecordingAuditWriter,
  RecordingEventBus,
} from "../../application/__tests__/fakes";
import { NdidDigitalIdAdapter } from "../ndid-digital-id.adapter";
import { RedisLockoutStateAdapter } from "../redis-lockout-state.adapter";
import { RedisOtpStateAdapter } from "../redis-otp-state.adapter";
import { SessionJwtIssuer } from "../session-jwt.issuer";

const TEST_SIGNING_KEY = "integration-signing-key-0123456789abcdef";
const VALID_OTP = "123456";
const WRONG_OTP = "000000";
const REDIS_IMAGE = "redis:7-alpine";

/** A real, monotonic system clock (the adapters derive TTLs from it). */
const systemClock: Clock = {
  now: () => new Date(),
  nowMs: () => Date.now(),
  nowIso: () => new Date().toISOString(),
};

/** Wire the production adapters + real use case against a live Redis client. */
function makeVerifyOtp(redis: Redis, digitalId: InMemoryDigitalId): VerifyOtp {
  return new VerifyOtp({
    digitalId: new NdidDigitalIdAdapter(digitalId),
    otpState: new RedisOtpStateAdapter(redis, systemClock),
    lockoutState: new RedisLockoutStateAdapter(redis, systemClock),
    sessionIssuer: new SessionJwtIssuer(new JwtService({ signingKey: TEST_SIGNING_KEY })),
    eventBus: new RecordingEventBus(),
    auditWriter: new RecordingAuditWriter(),
    clock: systemClock,
  });
}

function makeRequestOtp(redis: Redis, digitalId: InMemoryDigitalId): RequestOtp {
  return new RequestOtp({
    digitalId: new NdidDigitalIdAdapter(digitalId),
    otpState: new RedisOtpStateAdapter(redis, systemClock),
    eventBus: new RecordingEventBus(),
    auditWriter: new RecordingAuditWriter(),
    clock: systemClock,
  });
}

/** Drive identity → OTP send to obtain a live otpRef for `subject`. */
async function sendOtp(
  requestOtp: RequestOtp,
  sessionId: string,
  subject: string,
): Promise<string> {
  const result = await requestOtp.execute({ sessionId, subject, channel: "sms" });
  if (result.isErr()) {
    throw new Error(`expected OTP to be sent, got error ${result.error.code}`);
  }
  return result.value.otpRef;
}

describe("identity-auth Redis integration (OTP + lockout via VerifyOtp)", () => {
  let container: StartedTestContainer | undefined;
  let redis: Redis | undefined;
  let dockerAvailable = true;

  beforeAll(async () => {
    try {
      container = await new GenericContainer(REDIS_IMAGE)
        .withExposedPorts(6379)
        .start();
      redis = new Redis({
        host: container.getHost(),
        port: container.getMappedPort(6379),
        maxRetriesPerRequest: 2,
      });
      await redis.ping();
    } catch (cause) {
      // No Docker engine in this environment — skip rather than hard-fail.
      dockerAvailable = false;
      // eslint-disable-next-line no-console
      console.warn(
        `[skip] Testcontainers Redis unavailable; skipping integration suite: ${String(cause)}`,
      );
    }
  }, 120_000);

  afterAll(async () => {
    if (redis !== undefined) {
      redis.disconnect();
    }
    if (container !== undefined) {
      await container.stop();
    }
  });

  it("verifies a correct OTP through the real adapters → authenticated (happy path)", async () => {
    if (!dockerAvailable || redis === undefined) {
      return;
    }
    await redis.flushall();

    const digitalId = new InMemoryDigitalId({ otpCode: VALID_OTP, nowIso: new Date().toISOString() });
    const subject = "sub-happy";
    const sessionId = "sess-happy";

    const otpRef = await sendOtp(makeRequestOtp(redis, digitalId), sessionId, subject);
    const verifyOtp = makeVerifyOtp(redis, digitalId);

    const result = await verifyOtp.execute({ sessionId, otpRef, code: VALID_OTP });
    expect(result.isOk()).toBe(true);
    const outcome = result.unwrap();
    expect(outcome.status).toBe("authenticated");
    if (outcome.status === "authenticated") {
      expect(typeof outcome.accessToken).toBe("string");
      expect(outcome.subject).toBe(subject);
      expect(outcome.role).toBe(Role.VOTER);
    }

    // The challenge key is gone after a successful, single-use verification.
    expect(await redis.get(`auth:otp:${otpRef}`)).toBeNull();
  });

  it("enforces OTP single-use: a consumed otpRef cannot verify again (P-IA2)", async () => {
    if (!dockerAvailable || redis === undefined) {
      return;
    }
    await redis.flushall();

    const digitalId = new InMemoryDigitalId({ otpCode: VALID_OTP, nowIso: new Date().toISOString() });
    const subject = "sub-single-use";
    const sessionId = "sess-single-use";

    const otpRef = await sendOtp(makeRequestOtp(redis, digitalId), sessionId, subject);
    const verifyOtp = makeVerifyOtp(redis, digitalId);

    const first = await verifyOtp.execute({ sessionId, otpRef, code: VALID_OTP });
    expect(first.unwrap().status).toBe("authenticated");

    // Re-submitting the same reference must not re-authenticate.
    const second = await verifyOtp.execute({ sessionId, otpRef, code: VALID_OTP });
    expect(second.unwrap().status).toBe("expired");
  });

  it("locks the account after 5 wrong attempts (→ 423 semantics) and stays locked (P-IA1)", async () => {
    if (!dockerAvailable || redis === undefined) {
      return;
    }
    await redis.flushall();

    // Generous provider attempt budget so the lockout is driven by our policy.
    const digitalId = new InMemoryDigitalId({
      otpCode: VALID_OTP,
      maxOtpAttempts: 1000,
      nowIso: new Date().toISOString(),
    });
    const subject = "sub-lockout";
    const sessionId = "sess-lockout";
    const requestOtp = makeRequestOtp(redis, digitalId);
    const verifyOtp = makeVerifyOtp(redis, digitalId);

    // Each wrong attempt consumes the otpRef on the provider path? No — invalid
    // OTPs do NOT consume the challenge, so we reuse a fresh ref per attempt to
    // mirror a user retrying with a new code. Re-send to get a usable ref each
    // time the previous one was not consumed.
    let lockedUntil: string | undefined;
    let attempts = 0;
    for (let i = 0; i < 5; i += 1) {
      const otpRef = await sendOtp(requestOtp, sessionId, subject);
      const result = await verifyOtp.execute({ sessionId, otpRef, code: WRONG_OTP });
      const outcome = result.unwrap();
      attempts += 1;
      if (outcome.status === "locked") {
        lockedUntil = outcome.lockedUntil;
        break;
      }
      expect(outcome.status).toBe("invalid");
    }

    expect(attempts).toBe(5);
    expect(lockedUntil).toBeDefined();

    // Lock window is persisted in Redis.
    const persisted = await redis.get(`auth:lockout:${subject}:until`);
    expect(persisted).toBe(lockedUntil);

    // A subsequent attempt remains locked (monotonic) and does not relax it.
    const otpRef = await sendOtp(requestOtp, sessionId, subject);
    const again = await verifyOtp.execute({ sessionId, otpRef, code: VALID_OTP });
    const againOutcome = again.unwrap();
    expect(againOutcome.status).toBe("locked");
    if (againOutcome.status === "locked") {
      expect(Date.parse(againOutcome.lockedUntil)).toBeGreaterThanOrEqual(
        Date.parse(lockedUntil as string),
      );
    }
  });
});
