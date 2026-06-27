/**
 * Unit tests — RequestOtp use case.
 *
 * Uses the foundation InMemoryDigitalId mock plus in-memory port fakes. Runs in
 * the `unit` Vitest project (no IO).
 */

import { describe, expect, it } from "vitest";

import { InMemoryDigitalId } from "../../../../test/mocks/external";
import { AuthSessionState } from "../../domain";
import { RequestOtp } from "../index";
import {
  FakeClock,
  InMemoryOtpState,
  RecordingAuditWriter,
  RecordingEventBus,
} from "./fakes";

function makeUseCase(digitalId: InMemoryDigitalId) {
  const otpState = new InMemoryOtpState();
  const eventBus = new RecordingEventBus();
  const auditWriter = new RecordingAuditWriter();
  const clock = new FakeClock();
  const useCase = new RequestOtp({ digitalId, otpState, eventBus, auditWriter, clock });
  return { useCase, otpState, auditWriter };
}

describe("RequestOtp", () => {
  it("sends an OTP, stores its challenge state, and moves to OTP_SENT", async () => {
    const { useCase, otpState, auditWriter } = makeUseCase(new InMemoryDigitalId());

    const result = await useCase.execute({ sessionId: "sess-1", subject: "sub-001", channel: "sms" });

    expect(result.isOk()).toBe(true);
    const value = result.unwrap();
    expect(value.status).toBe(AuthSessionState.OTP_SENT);
    expect(value.otpRef).toBeTruthy();
    expect(value.channel).toBe("sms");

    // The challenge state was persisted under the issued otpRef (the verify bridge).
    const stored = await otpState.get(value.otpRef);
    expect(stored).not.toBeNull();
    expect(stored).toMatchObject({ sessionId: "sess-1", subject: "sub-001", channel: "sms" });
    expect(auditWriter.actions()).toContain("OtpRequested");
  });

  it("returns DEPENDENCY_UNAVAILABLE when the provider is unavailable", async () => {
    const { useCase, otpState } = makeUseCase(new InMemoryDigitalId({ unavailable: true }));

    const result = await useCase.execute({ sessionId: "sess-2", subject: "sub-001" });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("DEPENDENCY_UNAVAILABLE");
    expect(otpState.has("otp-1")).toBe(false);
  });

  it("rejects a blank subject with a validation error", async () => {
    const { useCase } = makeUseCase(new InMemoryDigitalId());

    const result = await useCase.execute({ sessionId: "sess-3", subject: "   " });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("VALIDATION_ERROR");
  });
});
