/**
 * InMemoryDigitalId — deterministic mock {@link DigitalIdPort} for development
 * and testing (task 11.2). Models OIDC verification + OTP with an explicit
 * "unavailable" mode and account-lock after repeated OTP failures.
 *
 * Determinism: identity verification is driven by the authorization code
 * prefix; OTP codes default to a fixed value; timestamps come from a fixed
 * clock. Test infrastructure only — safe placeholder data.
 *
 * Code conventions (defaults, override via options):
 *  - "valid-*"   → verified
 *  - "expired-*" → rejected (EXPIRED_CODE)
 *  - "lowial-*"  → rejected (ASSURANCE_TOO_LOW)
 *  - anything else → rejected (INVALID_CODE)
 */

import {
  type DigitalIdOtpChannel,
  type DigitalIdPort,
  type DigitalIdSendOtpRequest,
  type DigitalIdSendOtpResult,
  type DigitalIdVerifyIdentityRequest,
  type DigitalIdVerifyIdentityResult,
  type DigitalIdVerifyOtpRequest,
  type DigitalIdVerifyOtpResult,
} from "@election/shared-types";

/** Construction options for {@link InMemoryDigitalId}. */
export interface InMemoryDigitalIdOptions {
  /** Start in "unavailable" mode (every call returns `status: "unavailable"`). */
  readonly unavailable?: boolean;
  /** Whether the unavailable arm advertises `retryable` (default true). */
  readonly retryable?: boolean;
  /** The OTP code every `sendOtp` issues (default "123456"). */
  readonly otpCode?: string;
  /** OTP lifetime in seconds (default 300). */
  readonly otpTtlSeconds?: number;
  /** Max failed OTP attempts before the account locks (default 5). */
  readonly maxOtpAttempts?: number;
  /** Account lock duration in seconds after lockout (default 900). */
  readonly lockSeconds?: number;
  /** Fixed clock base; defaults to a constant ISO instant. */
  readonly nowIso?: string;
}

interface OtpState {
  readonly subject: string;
  readonly code: string;
  readonly expiresAtMs: number;
  attempts: number;
}

const DEFAULT_NOW_ISO = "2026-01-01T00:00:00.000Z";
const DEFAULT_OTP_CODE = "123456";
const DEFAULT_OTP_TTL_SECONDS = 300;
const DEFAULT_MAX_OTP_ATTEMPTS = 5;
const DEFAULT_LOCK_SECONDS = 900;

export class InMemoryDigitalId implements DigitalIdPort {
  private readonly otpCode: string;
  private readonly otpTtlSeconds: number;
  private readonly maxOtpAttempts: number;
  private readonly lockSeconds: number;
  private readonly baseMs: number;
  private readonly otps = new Map<string, OtpState>();
  private readonly lockedUntilMs = new Map<string, number>();
  private unavailable: boolean;
  private retryable: boolean;
  private otpSeq = 0;

  constructor(options: InMemoryDigitalIdOptions = {}) {
    this.otpCode = options.otpCode ?? DEFAULT_OTP_CODE;
    this.otpTtlSeconds = options.otpTtlSeconds ?? DEFAULT_OTP_TTL_SECONDS;
    this.maxOtpAttempts = options.maxOtpAttempts ?? DEFAULT_MAX_OTP_ATTEMPTS;
    this.lockSeconds = options.lockSeconds ?? DEFAULT_LOCK_SECONDS;
    this.baseMs = Date.parse(options.nowIso ?? DEFAULT_NOW_ISO);
    this.unavailable = options.unavailable ?? false;
    this.retryable = options.retryable ?? true;
  }

  /** Toggles the "unavailable" failure mode (used to exercise fallbacks). */
  setUnavailable(unavailable: boolean, retryable = true): void {
    this.unavailable = unavailable;
    this.retryable = retryable;
  }

  async verifyIdentity(
    request: DigitalIdVerifyIdentityRequest,
  ): Promise<DigitalIdVerifyIdentityResult> {
    if (this.unavailable) {
      return { status: "unavailable", retryable: this.retryable, message: "digital-id mock unavailable" };
    }

    const code = request.authorizationCode;
    if (code.startsWith("valid-")) {
      return {
        status: "verified",
        identity: {
          subject: `sub-${code.slice("valid-".length) || "default"}`,
          idTokenRef: `idtok-${code}`,
          assuranceLevel: "IAL2",
          verifiedAt: this.iso(0),
        },
      };
    }
    if (code.startsWith("expired-")) {
      return { status: "rejected", reason: "EXPIRED_CODE", message: "authorization code expired" };
    }
    if (code.startsWith("lowial-")) {
      return { status: "rejected", reason: "ASSURANCE_TOO_LOW", message: "assurance level below IAL2" };
    }
    return { status: "rejected", reason: "INVALID_CODE", message: "unknown authorization code" };
  }

  async sendOtp(request: DigitalIdSendOtpRequest): Promise<DigitalIdSendOtpResult> {
    if (this.unavailable) {
      return { status: "unavailable", retryable: this.retryable, message: "digital-id mock unavailable" };
    }

    const channel: DigitalIdOtpChannel = request.channel ?? "sms";
    const otpRef = `otp-${++this.otpSeq}`;
    const expiresAtMs = this.baseMs + this.otpTtlSeconds * 1000;
    this.otps.set(otpRef, { subject: request.subject, code: this.otpCode, expiresAtMs, attempts: 0 });

    return {
      status: "sent",
      otpRef,
      expiresAt: new Date(expiresAtMs).toISOString(),
      channel,
    };
  }

  async verifyOtp(request: DigitalIdVerifyOtpRequest): Promise<DigitalIdVerifyOtpResult> {
    if (this.unavailable) {
      return { status: "unavailable", retryable: this.retryable, message: "digital-id mock unavailable" };
    }

    const state = this.otps.get(request.otpRef);
    if (!state) {
      return { status: "expired" };
    }

    const lockedUntil = this.lockedUntilMs.get(state.subject);
    if (lockedUntil !== undefined) {
      return { status: "locked", lockedUntil: new Date(lockedUntil).toISOString() };
    }

    if (state.expiresAtMs <= this.baseMs) {
      this.otps.delete(request.otpRef);
      return { status: "expired" };
    }

    if (request.code === state.code) {
      this.otps.delete(request.otpRef);
      return { status: "verified", verifiedAt: this.iso(0) };
    }

    state.attempts += 1;
    const remainingAttempts = this.maxOtpAttempts - state.attempts;
    if (remainingAttempts <= 0) {
      const lockUntilMs = this.baseMs + this.lockSeconds * 1000;
      this.lockedUntilMs.set(state.subject, lockUntilMs);
      this.otps.delete(request.otpRef);
      return { status: "locked", lockedUntil: new Date(lockUntilMs).toISOString() };
    }
    return { status: "invalid", remainingAttempts };
  }

  private iso(offsetMs: number): string {
    return new Date(this.baseMs + offsetMs).toISOString();
  }
}
