/**
 * Interface-layer HTTP errors for the voter-registration outcomes
 * (api-spec.md — Error Mapping เพิ่มเติม).
 *
 * The completed application use cases surface failures as the foundation
 * {@link AppError} hierarchy, but the domain errors carry the foundation
 * `FORBIDDEN` / `CONFLICT` codes (→ 403 / 409). The api-spec asks for the
 * unit-specific semantic codes + statuses:
 *   - NOT_ELIGIBLE        → 403 Forbidden
 *   - ALREADY_REGISTERED  → 409 Conflict
 *   - REGISTRATION_CLOSED → 422 Unprocessable Entity   (distinct from 409!)
 *
 * Following the identity-auth precedent (`auth-flow.errors.ts` →
 * ACCOUNT_LOCKED/OTP_EXPIRED), the controller translates the domain errors into
 * these interface-layer {@link AppError}s carrying codes that are intentionally
 * outside the foundation {@link ErrorCode} union. The foundation
 * GlobalExceptionFilter resolves them additively via its
 * `EXTENDED_CODE_TO_STATUS` map (extended minimally for this unit — see the
 * filter), so we emit the api-spec codes/status without changing the foundation
 * error enum. `REGISTRATION_CLOSED` in particular MUST be remapped because the
 * domain `RegistrationClosedError` carries CONFLICT (409) while the api-spec
 * requires 422.
 *
 * Interface layer — depends only on the foundation domain primitives.
 */
import { AppError, type AppErrorOptions, type ErrorCode } from "../../../../core/domain";

/** Unit-specific semantic error codes surfaced by the voter-registration interface. */
export const VoterRegistrationErrorCode = {
  /** Voter is not eligible (age / household registration / revoked) — HTTP 403. */
  NOT_ELIGIBLE: "NOT_ELIGIBLE",
  /** Already registered online for this election — HTTP 409. */
  ALREADY_REGISTERED: "ALREADY_REGISTERED",
  /** Registration attempted outside the open window — HTTP 422. */
  REGISTRATION_CLOSED: "REGISTRATION_CLOSED",
} as const;

/**
 * Voter is not eligible to register (api-spec.md: 403, code `NOT_ELIGIBLE`).
 * The `code` is intentionally outside the foundation {@link ErrorCode} union;
 * the GlobalExceptionFilter resolves it via its additive code→status map.
 */
export class NotEligibleHttpError extends AppError {
  constructor(
    message = "ไม่มีสิทธิ์ลงคะแนนตามเงื่อนไขที่กำหนด",
    options: AppErrorOptions = {},
  ) {
    super(VoterRegistrationErrorCode.NOT_ELIGIBLE as unknown as ErrorCode, message, options);
  }
}

/**
 * Voter has already registered online for this election (api-spec.md: 409, code
 * `ALREADY_REGISTERED`). The `code` is intentionally outside the foundation
 * {@link ErrorCode} union (resolved by the filter's additive map).
 */
export class AlreadyRegisteredHttpError extends AppError {
  constructor(
    message = "ผู้ลงคะแนนได้ลงทะเบียนใช้สิทธิ์ออนไลน์สำหรับการเลือกตั้งนี้แล้ว",
    options: AppErrorOptions = {},
  ) {
    super(VoterRegistrationErrorCode.ALREADY_REGISTERED as unknown as ErrorCode, message, options);
  }
}

/**
 * Registration was attempted outside the open window (api-spec.md: 422, code
 * `REGISTRATION_CLOSED`). The `code` is intentionally outside the foundation
 * {@link ErrorCode} union (resolved by the filter's additive map) — and the
 * status (422) deliberately differs from the domain error's CONFLICT (409).
 */
export class RegistrationClosedHttpError extends AppError {
  constructor(
    message = "ขณะนี้อยู่นอกช่วงเวลาเปิดลงทะเบียนใช้สิทธิ์ออนไลน์",
    options: AppErrorOptions = {},
  ) {
    super(VoterRegistrationErrorCode.REGISTRATION_CLOSED as unknown as ErrorCode, message, options);
  }
}
