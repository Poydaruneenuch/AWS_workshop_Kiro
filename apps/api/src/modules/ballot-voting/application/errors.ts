/**
 * ballot-voting application errors.
 *
 * Orchestration-level failures raised by the use cases (poll-window and
 * draft-presence checks) that the domain layer does not own. They extend the
 * foundation {@link AppError} hierarchy; the interface layer (Phase 5) maps them
 * to HTTP additively (api-spec.md), exactly as it maps the domain errors:
 *   - {@link PollClosedError}        → 422 (POLL_CLOSED)
 *   - {@link NoSelectionPendingError} → 422 (NO_SELECTION_PENDING)
 *
 * User-facing messages are in Thai (codes/identifiers stay English).
 * Pure TypeScript — no framework / IO imports.
 */
import { AppError, AppErrorOptions, ErrorCode } from "../../../core/domain";

/**
 * Voting is not open for the election at the evaluated instant — the poll has
 * not opened yet or has already closed. Raised by LoadBallot (US-007) and again
 * by ConfirmBallot (re-check, D3-4) so a ballot can never be confirmed after the
 * poll closes mid-session.
 */
export class PollClosedError extends AppError {
  constructor(message = "หีบเลือกตั้งยังไม่เปิดหรือปิดแล้ว", options: AppErrorOptions = {}) {
    super(ErrorCode.VALIDATION, message, options);
  }
}

/**
 * Confirmation (or review) was attempted with no draft selections present —
 * the voter has not saved any choices for this session (US-008). Raised by
 * ConfirmBallot / ReviewBallot.
 */
export class NoSelectionPendingError extends AppError {
  constructor(message = "ยังไม่มีตัวเลือกที่บันทึกไว้สำหรับยืนยัน", options: AppErrorOptions = {}) {
    super(ErrorCode.VALIDATION, message, options);
  }
}
