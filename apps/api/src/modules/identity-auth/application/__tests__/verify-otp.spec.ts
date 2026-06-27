/**
 * Unit tests — VerifyOtp use case.
 *
 * Uses the foundation InMemoryDigitalId mock plus in-memory port fakes. Covers
 * authenticated / invalid / locked / expired outcomes and OTP single-use.
 * Runs in the `unit` Vitest project (no IO).
 */

import { describe, expect, it } from "vitest";

import { InMemoryDigitalId } from "../../../../test/mocks/external";
import { Role } from "../../../../core/domain";
import { RequestOtp, VerifyOtp } from "../index";
import {
  FakeClock,
  FakeSessionIssuer,
  InMemoryLockoutState,
  InMemoryOtpState,
  RecordingAuditWriter,
  RecordingEventBus,
} from "./fakes";

const SUBJECT = "sub-001";
const SESSION = "sess-1";
const VALID_CODE = "123456";

function makeHarness(digitalId: InMemoryDigitalId) {
  const otpState = new InMemoryOtpState();
  const lockoutState = new InMemoryLockoutState();
  const sessionIssuer = new FakeSessionIssuer();
  const eventBus = new RecordingEventBus();
  const auditWriter = new RecordingAuditWriter();
  const clock = new FakeClock();

  const requestOtp = new RequestOtp({ digitalId, otpState, eventBus, auditWriter, clock });
  const verifyOtp = new VerifyOtp({
    digitalId,
    otpState,
    lockoutState,
    sessionIssuer,
    eventBus,
    auditWriter,
    clock,
  });

  return { requestOtp, verifyOtp, otpState, lockoutState, sessionIssuer, eventBus, auditWriter, clock };
}

/** Seeds an OTP challenge via the RequestOtp use case; returns the otpRef. */
async function seedOtp(h: ReturnType<typeof makeHarness>): Promise<string> {
  const result = await h.requestOtp.execute({ sessionId: SESSION, subject: SUBJECT, channel: "sms" });
  return result.unwrap().otpRef;
}

describe("VerifyOtp", () => {
  it("authenticates on a correct OTP and issues a session", async () => {
    const h = makeHarness(new InMemoryDigitalId());
    const otpRef = await seedOtp(h);

    const result = await h.verifyOtp.execute({ sessionId: SESSION, otpRef, code: VALID_CODE });

    expect(result.isOk()).toBe(true);
    const outcome = result.unwrap();
    expect(outcome).toEqual({
      status: "authenticated",
      accessToken: `token-${SUBJECT}-${Role.VOTER}`,
      expiresIn: 900,
      subject: SUBJECT,
      role: Role.VOTER,
    });

    // A session was issued, the OTP was consumed (single-use), and the
    // authentication event was published + audited.
    expect(h.sessionIssuer.issued).toEqual([{ sub: SUBJECT, role: Role.VOTER }]);
    expect(h.otpState.has(otpRef)).toBe(false);
    expect(h.eventBus.names()).toContain("voter.otp.verified");
    expect(h.auditWriter.actions()).toContain("OtpVerified");
  });

  it("returns invalid with remaining attempts on a wrong OTP", async () => {
    const h = makeHarness(new InMemoryDigitalId());
    const otpRef = await seedOtp(h);

    const result = await h.verifyOtp.execute({ sessionId: SESSION, otpRef, code: "000000" });

    expect(result.unwrap()).toEqual({ status: "invalid", remainingAttempts: 4 });
    // The OTP ref is NOT consumed on a wrong attempt — retries remain possible.
    expect(h.otpState.has(otpRef)).toBe(true);
  });

  it("locks the account after the failure threshold and rejects further attempts", async () => {
    // Provider never locks (high cap) so OUR LockoutPolicy drives the lock at 5.
    const h = makeHarness(new InMemoryDigitalId({ maxOtpAttempts: 99 }));
    const otpRef = await seedOtp(h);

    const remaining: Array<number | undefined> = [];
    let lockedUntil: string | undefined;
    for (let i = 0; i < 5; i += 1) {
      const outcome = (await h.verifyOtp.execute({ sessionId: SESSION, otpRef, code: "000000" })).unwrap();
      if (outcome.status === "invalid") {
        remaining.push(outcome.remainingAttempts);
      } else if (outcome.status === "locked") {
        lockedUntil = outcome.lockedUntil;
      }
    }

    expect(remaining).toEqual([4, 3, 2, 1]);
    expect(lockedUntil).toBeDefined();
    expect(h.eventBus.names()).toContain("voter.account.locked");
    expect(h.auditWriter.actions()).toContain("AccountLocked");

    // A subsequent attempt is rejected up-front as locked (no provider call).
    const after = (await h.verifyOtp.execute({ sessionId: SESSION, otpRef, code: VALID_CODE })).unwrap();
    expect(after.status).toBe("locked");
  });

  it("reports expired for an unknown OTP reference", async () => {
    const h = makeHarness(new InMemoryDigitalId());

    const result = await h.verifyOtp.execute({ sessionId: SESSION, otpRef: "does-not-exist", code: VALID_CODE });

    expect(result.unwrap()).toEqual({ status: "expired" });
  });

  it("reports expired for an OTP whose challenge has elapsed", async () => {
    const h = makeHarness(new InMemoryDigitalId());
    const otpRef = await seedOtp(h);

    // Advance past the 5-minute challenge window.
    h.clock.advance(6 * 60 * 1000);
    const result = await h.verifyOtp.execute({ sessionId: SESSION, otpRef, code: VALID_CODE });

    expect(result.unwrap()).toEqual({ status: "expired" });
    expect(h.otpState.has(otpRef)).toBe(false);
  });

  it("enforces OTP single-use: a verified ref cannot verify again", async () => {
    const h = makeHarness(new InMemoryDigitalId());
    const otpRef = await seedOtp(h);

    const first = await h.verifyOtp.execute({ sessionId: SESSION, otpRef, code: VALID_CODE });
    expect(first.unwrap().status).toBe("authenticated");

    const second = await h.verifyOtp.execute({ sessionId: SESSION, otpRef, code: VALID_CODE });
    expect(second.unwrap().status).not.toBe("authenticated");
    expect(second.unwrap().status).toBe("expired");
  });

  it("returns DEPENDENCY_UNAVAILABLE when the provider is unavailable", async () => {
    const digitalId = new InMemoryDigitalId();
    const h = makeHarness(digitalId);
    const otpRef = await seedOtp(h);

    digitalId.setUnavailable(true);
    const result = await h.verifyOtp.execute({ sessionId: SESSION, otpRef, code: VALID_CODE });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("DEPENDENCY_UNAVAILABLE");
  });
});
