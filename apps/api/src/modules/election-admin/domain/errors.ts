/**
 * election-admin domain errors.
 *
 * Extend the foundation {@link AppError} hierarchy with semantic failures of the
 * election configuration and poll-schedule state machines. The interface layer
 * (task 5.x) maps these to HTTP:
 *   - {@link InvalidElectionTransitionError} → 409 Conflict
 *   - {@link InvalidPollTransitionError}     → 409 Conflict
 *   - {@link DuplicateCandidateNumberError}  → 409 Conflict
 *   - {@link ScheduleExtensionError}         → 400 Validation
 *
 * User-facing messages are in Thai (codes/identifiers stay English).
 * Pure TypeScript — no framework / IO imports.
 */
import { AppError, AppErrorOptions, ErrorCode } from "../../../core/domain";

/** An Election lifecycle transition was requested that the state machine forbids. */
export class InvalidElectionTransitionError extends AppError {
  constructor(message = "ลำดับสถานะการเลือกตั้งไม่ถูกต้อง", options: AppErrorOptions = {}) {
    super(ErrorCode.CONFLICT, message, options);
  }
}

/** A PollSchedule state transition was requested that the state machine forbids. */
export class InvalidPollTransitionError extends AppError {
  constructor(message = "ลำดับสถานะการเปิด-ปิดหีบไม่ถูกต้อง", options: AppErrorOptions = {}) {
    super(ErrorCode.CONFLICT, message, options);
  }
}

/** A candidate number collides within its `(ballotType, districtCode)` scope. */
export class DuplicateCandidateNumberError extends AppError {
  constructor(message = "หมายเลขผู้สมัครซ้ำในเขต/ประเภทบัตรเดียวกัน", options: AppErrorOptions = {}) {
    super(ErrorCode.CONFLICT, message, options);
  }
}

/** The election cannot be configured because required candidates are missing. */
export class IncompleteElectionError extends AppError {
  constructor(message = "ยังไม่สามารถยืนยันการตั้งค่า: ผู้สมัครยังไม่ครบ", options: AppErrorOptions = {}) {
    super(ErrorCode.VALIDATION, message, options);
  }
}

/**
 * An `extend` was rejected: the new close instant does not move strictly
 * forward (monotonicity — property P-EA2), or the poll is already closed.
 */
export class ScheduleExtensionError extends AppError {
  constructor(message = "ขยายเวลาปิดหีบได้เฉพาะไปข้างหน้าเท่านั้น", options: AppErrorOptions = {}) {
    super(ErrorCode.VALIDATION, message, options);
  }
}
