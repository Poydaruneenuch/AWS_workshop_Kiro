/**
 * Property-based test — P-IA2: OTP single-use / no-reuse (correctness.md).
 *
 * Property: an OTP reference that has been verified (consumed) once can never
 * verify again — `consume` invalidates it idempotently. This is validated
 * against the in-memory {@link InMemoryOtpState} fake + the real {@link VerifyOtp}
 * logic, with a permissive Digital ID stub so the single-use guarantee is
 * governed purely by our OTP-state + verify logic (not the provider).
 *
 * Validates US-005. Runs in the `pbt` Vitest project (`*.properties.spec.ts`),
 * 300 runs with shrinking enabled.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { VerifyOtp } from "../index";
import {
  FakeClock,
  FakeSessionIssuer,
  InMemoryLockoutState,
  InMemoryOtpState,
  RecordingAuditWriter,
  RecordingEventBus,
  StubDigitalId,
} from "./fakes";

const NUM_RUNS = 300;

/** Non-empty, non-whitespace strings (valid Subject / OtpChallengeRef values). */
const nonBlankString = fc.string({ minLength: 1, maxLength: 24 }).filter((s) => s.trim().length > 0);

describe("P-IA2: OTP single-use / no-reuse", () => {
  it("a verified OTP ref cannot be verified a second time (300 runs)", async () => {
    await fc.assert(
      fc.asyncProperty(nonBlankString, nonBlankString, nonBlankString, async (otpRef, subject, code) => {
        // Fresh state per run.
        const otpState = new InMemoryOtpState();
        const clock = new FakeClock();
        const verifyOtp = new VerifyOtp({
          digitalId: new StubDigitalId(code),
          otpState,
          lockoutState: new InMemoryLockoutState(),
          sessionIssuer: new FakeSessionIssuer(),
          eventBus: new RecordingEventBus(),
          auditWriter: new RecordingAuditWriter(),
          clock,
        });

        // Seed an active (un-expired) challenge.
        await otpState.put(otpRef, {
          sessionId: "sess",
          subject,
          expiresAt: new Date(clock.nowMs() + 10 * 60 * 1000).toISOString(),
          channel: "sms",
        });

        const first = (await verifyOtp.execute({ sessionId: "sess", otpRef, code })).unwrap();

        if (first.status === "authenticated") {
          // Single-use: the ref is invalidated and a reuse must NOT verify.
          expect(otpState.has(otpRef)).toBe(false);

          const second = (await verifyOtp.execute({ sessionId: "sess", otpRef, code })).unwrap();
          expect(second.status).not.toBe("authenticated");
          expect(second.status).toBe("expired");
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("an explicitly consumed OTP ref cannot subsequently verify (300 runs)", async () => {
    await fc.assert(
      fc.asyncProperty(nonBlankString, nonBlankString, nonBlankString, async (otpRef, subject, code) => {
        const otpState = new InMemoryOtpState();
        const clock = new FakeClock();
        const verifyOtp = new VerifyOtp({
          digitalId: new StubDigitalId(code),
          otpState,
          lockoutState: new InMemoryLockoutState(),
          sessionIssuer: new FakeSessionIssuer(),
          eventBus: new RecordingEventBus(),
          auditWriter: new RecordingAuditWriter(),
          clock,
        });

        await otpState.put(otpRef, {
          sessionId: "sess",
          subject,
          expiresAt: new Date(clock.nowMs() + 10 * 60 * 1000).toISOString(),
          channel: "sms",
        });

        // Consume out-of-band (models a prior successful verification / expiry).
        await otpState.consume(otpRef);

        const outcome = (await verifyOtp.execute({ sessionId: "sess", otpRef, code })).unwrap();
        expect(outcome.status).toBe("expired");
      }),
      { numRuns: NUM_RUNS },
    );
  });
});
