/**
 * DigitalIdPort — Anti-Corruption Layer (ACL) contract for the national Digital
 * ID providers ThaiD / NDID, used by the identity-auth unit (integration.md §2).
 *
 * Covers OIDC identity verification (authorization-code exchange) plus a
 * second factor via OTP (send + verify). Repeated OTP failures lock the
 * account (product requirement "ล็อกบัญชีเมื่อยืนยันผิดหลายครั้ง").
 *
 * Pure TypeScript — no framework / IO imports and no dependency on the domain
 * `Result` class. Outcomes are self-contained discriminated unions including an
 * explicit `"unavailable"` arm. The infrastructure adapter handles token
 * expiry/refresh and maps a provider outage to `"unavailable"` (reject login
 * with a clear message + audit log).
 */

/** Why an OIDC identity verification was rejected. */
export type DigitalIdRejectionReason =
  /** Authorization code is malformed or unknown. */
  | "INVALID_CODE"
  /** Authorization code has expired. */
  | "EXPIRED_CODE"
  /** PKCE verifier did not match the original challenge. */
  | "PKCE_MISMATCH"
  /** Nonce did not match the value supplied at authorization time. */
  | "NONCE_MISMATCH"
  /** Provider identity-assurance level is below the required threshold. */
  | "ASSURANCE_TOO_LOW";

/** OTP delivery channels offered by the Digital ID provider. */
export type DigitalIdOtpChannel = "sms" | "email";

/** Request to verify identity via the OIDC authorization-code flow. */
export interface DigitalIdVerifyIdentityRequest {
  /** Authorization code returned by the provider's redirect. */
  readonly authorizationCode: string;
  /** Redirect URI registered for the OIDC client. */
  readonly redirectUri: string;
  /** PKCE code verifier (RFC 7636), when PKCE is in use. */
  readonly codeVerifier?: string;
  /** Nonce echoed back for replay protection, when supplied at auth time. */
  readonly nonce?: string;
}

/** A successfully verified Digital ID subject. No PII is exposed to inner layers. */
export interface DigitalIdVerifiedIdentity {
  /** OIDC `sub` — opaque (pairwise) provider subject identifier. */
  readonly subject: string;
  /** Opaque handle to the verified ID token (no PII), for audit correlation. */
  readonly idTokenRef: string;
  /** Identity/authenticator assurance level, e.g. "IAL2" / "AAL2". */
  readonly assuranceLevel?: string;
  /** When the identity was verified (ISO-8601). */
  readonly verifiedAt: string;
}

/** Outcome of {@link DigitalIdPort.verifyIdentity}. Discriminated on `status`. */
export type DigitalIdVerifyIdentityResult =
  | {
      /** Identity verified successfully. */
      readonly status: "verified";
      /** The verified subject. */
      readonly identity: DigitalIdVerifiedIdentity;
    }
  | {
      /** Verification was rejected. */
      readonly status: "rejected";
      /** Why verification failed. */
      readonly reason: DigitalIdRejectionReason;
      /** Optional non-sensitive diagnostic message. */
      readonly message?: string;
    }
  | {
      /** The provider could not be reached / timed out. */
      readonly status: "unavailable";
      /** Whether the caller may safely retry. */
      readonly retryable: boolean;
      /** Optional non-sensitive diagnostic message. */
      readonly message?: string;
    };

/** Request to send an OTP to a previously verified subject. */
export interface DigitalIdSendOtpRequest {
  /** Verified subject (`sub`) from {@link DigitalIdPort.verifyIdentity}. */
  readonly subject: string;
  /** Preferred delivery channel; the provider may fall back to its default. */
  readonly channel?: DigitalIdOtpChannel;
}

/** Outcome of {@link DigitalIdPort.sendOtp}. Discriminated on `status`. */
export type DigitalIdSendOtpResult =
  | {
      /** OTP dispatched. */
      readonly status: "sent";
      /** Opaque reference correlating a later {@link DigitalIdVerifyOtpRequest}. */
      readonly otpRef: string;
      /** When the OTP expires (ISO-8601). */
      readonly expiresAt: string;
      /** Channel the OTP was delivered on. */
      readonly channel: DigitalIdOtpChannel;
    }
  | {
      /** Too many OTP requests for this subject. */
      readonly status: "rate_limited";
      /** Seconds to wait before requesting another OTP. */
      readonly retryAfterSeconds: number;
    }
  | {
      /** The provider could not be reached / timed out. */
      readonly status: "unavailable";
      /** Whether the caller may safely retry. */
      readonly retryable: boolean;
      /** Optional non-sensitive diagnostic message. */
      readonly message?: string;
    };

/** Request to verify a submitted OTP code. */
export interface DigitalIdVerifyOtpRequest {
  /** Reference from {@link DigitalIdSendOtpResult}. */
  readonly otpRef: string;
  /** The OTP code entered by the user. */
  readonly code: string;
}

/** Outcome of {@link DigitalIdPort.verifyOtp}. Discriminated on `status`. */
export type DigitalIdVerifyOtpResult =
  | {
      /** OTP verified successfully. */
      readonly status: "verified";
      /** When the OTP was verified (ISO-8601). */
      readonly verifiedAt: string;
    }
  | {
      /** OTP code was incorrect. */
      readonly status: "invalid";
      /** Attempts remaining before the account is locked. */
      readonly remainingAttempts: number;
    }
  | {
      /** OTP reference is unknown or has expired. */
      readonly status: "expired";
    }
  | {
      /** Too many failed attempts — the account is temporarily locked. */
      readonly status: "locked";
      /** When the lock lifts (ISO-8601). */
      readonly lockedUntil: string;
    }
  | {
      /** The provider could not be reached / timed out. */
      readonly status: "unavailable";
      /** Whether the caller may safely retry. */
      readonly retryable: boolean;
      /** Optional non-sensitive diagnostic message. */
      readonly message?: string;
    };

/** ACL port for Digital ID (ThaiD / NDID) — OIDC verification + OTP. */
export interface DigitalIdPort {
  /** Verifies identity via the OIDC authorization-code flow. */
  verifyIdentity(
    request: DigitalIdVerifyIdentityRequest,
  ): Promise<DigitalIdVerifyIdentityResult>;
  /** Sends a one-time passcode to a verified subject. */
  sendOtp(request: DigitalIdSendOtpRequest): Promise<DigitalIdSendOtpResult>;
  /** Verifies a one-time passcode previously sent to the subject. */
  verifyOtp(request: DigitalIdVerifyOtpRequest): Promise<DigitalIdVerifyOtpResult>;
}
