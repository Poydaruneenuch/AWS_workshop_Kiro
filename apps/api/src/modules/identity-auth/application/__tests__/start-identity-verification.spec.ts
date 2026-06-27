/**
 * Unit tests — StartIdentityVerification use case.
 *
 * Uses the foundation InMemoryDigitalId mock plus in-memory port fakes. Runs in
 * the `unit` Vitest project (no IO).
 */

import { describe, expect, it } from "vitest";

import { InMemoryDigitalId } from "../../../../test/mocks/external";
import { AuthSessionState } from "../../domain";
import { StartIdentityVerification } from "../index";
import { FakeClock, RecordingAuditWriter, RecordingEventBus } from "./fakes";

function makeUseCase(digitalId: InMemoryDigitalId) {
  const eventBus = new RecordingEventBus();
  const auditWriter = new RecordingAuditWriter();
  const clock = new FakeClock();
  const useCase = new StartIdentityVerification({ digitalId, eventBus, auditWriter, clock });
  return { useCase, eventBus, auditWriter, clock };
}

describe("StartIdentityVerification", () => {
  it("verifies identity and creates an IDENTITY_VERIFIED session", async () => {
    const { useCase, eventBus, auditWriter } = makeUseCase(new InMemoryDigitalId());

    const result = await useCase.execute({
      sessionId: "sess-1",
      authorizationCode: "valid-001",
      redirectUri: "https://app.example/callback",
      codeVerifier: "pkce-verifier",
    });

    expect(result.isOk()).toBe(true);
    const value = result.unwrap();
    expect(value.sessionId).toBe("sess-1");
    expect(value.subject).toBe("sub-001");
    expect(value.status).toBe(AuthSessionState.IDENTITY_VERIFIED);

    // Publishes voter.identity.verified and writes an audit entry.
    expect(eventBus.names()).toEqual(["voter.identity.verified"]);
    expect(auditWriter.actions()).toContain("IdentityVerified");
  });

  it("returns UNAUTHORIZED when the provider rejects the code", async () => {
    const { useCase, eventBus, auditWriter } = makeUseCase(new InMemoryDigitalId());

    const result = await useCase.execute({
      sessionId: "sess-2",
      authorizationCode: "expired-xyz",
      redirectUri: "https://app.example/callback",
    });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("UNAUTHORIZED");
    expect(result.unwrapErr().details).toMatchObject({ reason: "EXPIRED_CODE" });
    expect(eventBus.published).toHaveLength(0);
    expect(auditWriter.records).toHaveLength(0);
  });

  it("returns DEPENDENCY_UNAVAILABLE when the provider is unavailable", async () => {
    const digitalId = new InMemoryDigitalId({ unavailable: true });
    const { useCase } = makeUseCase(digitalId);

    const result = await useCase.execute({
      sessionId: "sess-3",
      authorizationCode: "valid-001",
      redirectUri: "https://app.example/callback",
    });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("DEPENDENCY_UNAVAILABLE");
  });
});
