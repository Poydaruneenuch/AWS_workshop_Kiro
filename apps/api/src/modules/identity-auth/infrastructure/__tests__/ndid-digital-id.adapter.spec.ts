/**
 * Unit tests for {@link NdidDigitalIdAdapter} — the ThaiD/NDID ACL stub that
 * currently delegates to the foundation `InMemoryDigitalId` mock.
 *
 * Confirms each port method forwards to the delegate so the identity → OTP →
 * session flow is exercisable today. The real OIDC (Auth Code + PKCE) client
 * replaces the delegate later (see the adapter's file-header TODO).
 */

import { describe, expect, it } from "vitest";

import { InMemoryDigitalId } from "../../../../test/mocks/external";
import { NdidDigitalIdAdapter } from "../ndid-digital-id.adapter";

describe("NdidDigitalIdAdapter (delegating stub)", () => {
  const verifyRequest = {
    authorizationCode: "valid-abc",
    redirectUri: "https://app.example/callback",
    codeVerifier: "pkce-verifier",
    nonce: "nonce-1",
  };

  it("delegates verifyIdentity to the backing DigitalIdPort", async () => {
    const adapter = new NdidDigitalIdAdapter(new InMemoryDigitalId());

    const result = await adapter.verifyIdentity(verifyRequest);

    expect(result.status).toBe("verified");
    if (result.status === "verified") {
      expect(result.identity.subject).toBe("sub-abc");
    }
  });

  it("delegates sendOtp + verifyOtp, completing the OTP round trip", async () => {
    const delegate = new InMemoryDigitalId({ otpCode: "654321" });
    const adapter = new NdidDigitalIdAdapter(delegate);

    const sent = await adapter.sendOtp({ subject: "sub-abc", channel: "sms" });
    expect(sent.status).toBe("sent");
    if (sent.status !== "sent") {
      throw new Error("expected OTP to be sent");
    }

    const verified = await adapter.verifyOtp({ otpRef: sent.otpRef, code: "654321" });
    expect(verified.status).toBe("verified");
  });

  it("propagates the delegate's unavailable mode", async () => {
    const adapter = new NdidDigitalIdAdapter(new InMemoryDigitalId({ unavailable: true }));

    const result = await adapter.verifyIdentity(verifyRequest);

    expect(result.status).toBe("unavailable");
  });
});
