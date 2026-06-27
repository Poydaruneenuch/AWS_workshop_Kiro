/**
 * identity-auth domain errors.
 *
 * Extend the foundation {@link AppError} hierarchy with semantic failures of the
 * authentication flow. The interface layer (task 4.2) maps these to HTTP:
 *   - {@link AccountLockedError} → 423 Locked
 *   - {@link InvalidOtpError}    → 401 Unauthorized
 *   - {@link InvalidAuthTransitionError} → 409 Conflict
 *
 * User-facing messages are in Thai (code/identifiers stay English).
 * Pure TypeScript — no framework / IO imports.
 */
import { AppError, AppErrorOptions, ErrorCode } from "../../../core/domain";

/**
 * A flow transition was requested that the {@link AuthSession} state machine
 * does not allow (e.g. verifying OTP before identity is verified).
 */
export class InvalidAuthTransitionError extends AppError {
  constructor(message = "ลำดับขั้นตอนการยืนยันตัวตนไม่ถูกต้อง", options: AppErrorOptions = {}) {
    super(ErrorCode.CONFLICT, message, options);
  }
}

/** The account is locked due to too many failed OTP attempts (maps to HTTP 423). */
export class AccountLockedError extends AppError {
  constructor(message = "บัญชีถูกล็อกชั่วคราวเนื่องจากยืนยัน OTP ผิดหลายครั้ง กรุณาลองใหม่ภายหลัง", options: AppErrorOptions = {}) {
    super(ErrorCode.FORBIDDEN, message, options);
  }
}

/** The supplied OTP code was incorrect (account not yet locked). */
export class InvalidOtpError extends AppError {
  constructor(message = "รหัส OTP ไม่ถูกต้อง", options: AppErrorOptions = {}) {
    super(ErrorCode.UNAUTHORIZED, message, options);
  }
}
