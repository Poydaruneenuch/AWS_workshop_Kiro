/**
 * NdidDigitalIdAdapter — Anti-Corruption Layer (ACL) implementation of
 * {@link DigitalIdPort} for the national Digital ID providers ThaiD / NDID
 * (modules/identity-auth/infrastructure).
 *
 * ## Current status: STUB (delegating)
 * No ThaiD/NDID specification or credentials are available yet
 * (resources.md → "Digital ID (ThaiD/NDID) — ยังไม่มี spec/credentials"). This
 * adapter therefore **delegates** every operation to an injected
 * {@link DigitalIdPort} — in dev/test the foundation `InMemoryDigitalId` mock —
 * so the full identity → OTP → session flow is exercisable end-to-end today.
 *
 * The class is deliberately shaped as the seam where the real provider client
 * plugs in later: it implements the same port the rest of the system already
 * depends on, so swapping the delegate for a live OIDC (Authorization Code +
 * PKCE) client is a wiring change only — no application/domain code changes.
 *
 * ## TODO (real ThaiD/NDID integration)
 * Replace the delegate with a concrete OIDC client that:
 *   1. exchanges the `authorizationCode` + PKCE `codeVerifier` at the provider's
 *      token endpoint (validating `nonce` for replay protection);
 *   2. validates the returned ID token (issuer, audience, signature via JWKS)
 *      and enforces the required assurance level (e.g. IAL2 / AAL2);
 *   3. drives the provider's OTP send / verify endpoints, mapping transport and
 *      provider faults to the port's `"unavailable"` arm and token expiry to a
 *      transparent refresh;
 *   4. exposes only the opaque `subject` / `idTokenRef` to inner layers (no PII).
 *
 * Outbound adapter — framework / IO is allowed here; the application layer
 * depends only on the {@link DigitalIdPort} interface.
 */
import type {
  DigitalIdPort,
  DigitalIdSendOtpRequest,
  DigitalIdSendOtpResult,
  DigitalIdVerifyIdentityRequest,
  DigitalIdVerifyIdentityResult,
  DigitalIdVerifyOtpRequest,
  DigitalIdVerifyOtpResult,
} from "@election/shared-types";

export class NdidDigitalIdAdapter implements DigitalIdPort {
  /**
   * @param delegate The backing {@link DigitalIdPort}. In dev/test this is the
   *   foundation `InMemoryDigitalId`; in production it will be a real ThaiD/NDID
   *   OIDC client (see the TODO in the file header).
   */
  constructor(private readonly delegate: DigitalIdPort) {}

  verifyIdentity(
    request: DigitalIdVerifyIdentityRequest,
  ): Promise<DigitalIdVerifyIdentityResult> {
    // TODO: replace with real OIDC Authorization Code + PKCE token exchange.
    return this.delegate.verifyIdentity(request);
  }

  sendOtp(request: DigitalIdSendOtpRequest): Promise<DigitalIdSendOtpResult> {
    // TODO: replace with the real provider OTP-send endpoint.
    return this.delegate.sendOtp(request);
  }

  verifyOtp(request: DigitalIdVerifyOtpRequest): Promise<DigitalIdVerifyOtpResult> {
    // TODO: replace with the real provider OTP-verify endpoint.
    return this.delegate.verifyOtp(request);
  }
}
