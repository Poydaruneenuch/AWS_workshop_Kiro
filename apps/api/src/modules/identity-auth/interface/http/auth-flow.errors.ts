/**
 * Interface-layer HTTP errors for the identity-auth OTP-verify outcomes
 * (api-spec.md — Error Mapping).
 *
 * The {@link VerifyOtp} use case returns a discriminated *outcome* (it does not
 * throw for the `locked` / `expired` arms). The controller translates those
 * arms into thrown {@link AppError}s carrying the unit-specific semantic codes
 * `ACCOUNT_LOCKED` / `OTP_EXPIRED`, which the foundation GlobalExceptionFilter
 * maps additively to HTTP 423 / 410. Keeping these as interface-layer errors
 * (rather than reusing the domain {@link AccountLockedError}, which carries the
 * foundation FORBIDDEN/403 code) lets us emit the api-spec codes/status without
 * changing the foundation error enum.
 *
 * Interface layer — depends only on the foundation domain primitives.
 */
import { AppError, type AppErrorOptions, type ErrorCode } from "../../../../core/domain";

/** Unit-specific semantic error codes surfaced by the identity-auth interface. */
export const IdentityAuthErrorCode = {
  /** Account temporarily locked after repeated OTP failures (→ HTTP 423). */
  ACCOUNT_LOCKED: "ACCOUNT_LOCKED",
  /** OTP reference unknown, expired, or already used (→ HTTP 410). */
  OTP_EXPIRED: "OTP_EXPIRED",
} as const;

/**
 * Account is locked (api-spec.md: 423 LOCKED, code `ACCOUNT_LOCKED`,
 * `details.lockedUntil`). The `code` is intentionally outside the foundation
 * {@link ErrorCode} union; the GlobalExceptionFilter resolves it via its
 * additive code→status map.
 */
export class AccountLockedHttpError extends AppError {
  constructor(
    message = "บัญชีถูกล็อกชั่วคราวเนื่องจากยืนยัน OTP ผิดหลายครั้ง กรุณาลองใหม่ภายหลัง",
    options: AppErrorOptions = {},
  ) {
    super(IdentityAuthErrorCode.ACCOUNT_LOCKED as unknown as ErrorCode, message, options);
  }
}

/**
 * OTP reference is unknown / expired / already used (api-spec.md: 410 GONE,
 * code `OTP_EXPIRED`). The `code` is intentionally outside the foundation
 * {@link ErrorCode} union (resolved by the filter's additive map).
 */
export class OtpExpiredHttpError extends AppError {
  constructor(
    message = "รหัส OTP หมดอายุหรือถูกใช้ไปแล้ว กรุณาขอรหัสใหม่",
    options: AppErrorOptions = {},
  ) {
    super(IdentityAuthErrorCode.OTP_EXPIRED as unknown as ErrorCode, message, options);
  }
}
