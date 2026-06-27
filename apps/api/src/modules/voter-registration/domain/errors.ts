/**
 * voter-registration domain errors.
 *
 * Extend the foundation {@link AppError} hierarchy with semantic failures of the
 * eligibility / registration / vote-cast state machines. The interface layer
 * (task 5.x) maps these to HTTP + the error envelope `{ error: { code, ... } }`:
 *   - {@link RegistrationClosedError}      → 409 Conflict   (REGISTRATION_CLOSED)
 *   - {@link AlreadyRegisteredError}       → 409 Conflict   (ALREADY_REGISTERED)
 *   - {@link NotEligibleError}             → 403 Forbidden  (NOT_ELIGIBLE)
 *   - {@link InvalidVoteCastTransitionError} → 409 Conflict (INVALID_STATE)
 *
 * User-facing messages are in Thai (codes/identifiers stay English).
 * Pure TypeScript — no framework / IO imports.
 */
import { AppError, AppErrorOptions, ErrorCode } from "../../../core/domain";

/**
 * Registration was attempted while the {@link RegistrationWindow} is not open
 * (now is before `opensAt` or at/after `closesAt`). Window enforcement is
 * independent of eligibility (correctness.md — P-VR3).
 */
export class RegistrationClosedError extends AppError {
  constructor(message = "ขณะนี้อยู่นอกช่วงเวลาเปิดลงทะเบียนใช้สิทธิ์ออนไลน์", options: AppErrorOptions = {}) {
    super(ErrorCode.CONFLICT, message, options);
  }
}

/** The voter has already registered online for this election (unique voter+election). */
export class AlreadyRegisteredError extends AppError {
  constructor(message = "ผู้ลงคะแนนได้ลงทะเบียนใช้สิทธิ์ออนไลน์สำหรับการเลือกตั้งนี้แล้ว", options: AppErrorOptions = {}) {
    super(ErrorCode.CONFLICT, message, options);
  }
}

/** The person is not eligible to vote (age, household registration, or revoked). */
export class NotEligibleError extends AppError {
  constructor(message = "ไม่มีสิทธิ์ลงคะแนนตามเงื่อนไขที่กำหนด", options: AppErrorOptions = {}) {
    super(ErrorCode.FORBIDDEN, message, options);
  }
}

/**
 * A {@link VoteCastStatus} transition was requested that the state machine does
 * not allow (e.g. confirming a cast that is already terminal).
 */
export class InvalidVoteCastTransitionError extends AppError {
  constructor(message = "ลำดับสถานะการใช้สิทธิ์ไม่ถูกต้อง", options: AppErrorOptions = {}) {
    super(ErrorCode.CONFLICT, message, options);
  }
}
