/**
 * ballot-voting domain errors.
 *
 * Extend the foundation {@link AppError} hierarchy with semantic failures of the
 * ballot selection rules and the BallotSession state machine. The interface
 * layer (task 5.1) maps these to HTTP:
 *   - {@link InvalidSelectionError}       → 400 Validation (INVALID_SELECTION)
 *   - {@link BallotAlreadyConfirmedError} → 409 Conflict   (BALLOT_ALREADY_CONFIRMED)
 *
 * User-facing messages are in Thai (codes/identifiers stay English).
 * Pure TypeScript — no framework / IO imports.
 */
import { AppError, AppErrorOptions, ErrorCode } from "../../../core/domain";

/**
 * A voter's selections violate the ballot rules: too many picks for the ballot
 * kind, or an abstain (`NoVoteOption`) combined with a candidate pick on the
 * same ballot (mutually-exclusive). See {@link BallotSelectionRules} / P-BV1.
 */
export class InvalidSelectionError extends AppError {
  constructor(message = "ตัวเลือกในบัตรไม่ถูกต้องตามกติกา", options: AppErrorOptions = {}) {
    super(ErrorCode.VALIDATION, message, options);
  }
}

/**
 * A mutating operation (select/confirm-with-changes) was attempted on a ballot
 * session that is already CONFIRMED. CONFIRMED is terminal and immutable
 * (P-BV2): the operation is rejected without mutating the session.
 */
export class BallotAlreadyConfirmedError extends AppError {
  constructor(message = "บัตรได้รับการยืนยันแล้ว ไม่สามารถแก้ไขได้", options: AppErrorOptions = {}) {
    super(ErrorCode.CONFLICT, message, options);
  }
}
