/**
 * Interface-layer HTTP errors for the ballot-voting outcomes
 * (api-spec.md — Error Mapping เพิ่มเติม).
 *
 * The completed use cases surface failures as the foundation {@link AppError}
 * hierarchy, but their codes do not match the api-spec semantic codes/statuses:
 *   - application `PollClosedError`        carries VALIDATION (→ 400)
 *   - application `NoSelectionPendingError` carries VALIDATION (→ 400)
 *   - domain `InvalidSelectionError`        carries VALIDATION (→ 400)
 *   - domain `BallotAlreadyConfirmedError`  carries CONFLICT   (→ 409)
 *
 * The api-spec requires the unit-specific semantic codes + statuses:
 *   - POLL_CLOSED               → 422 Unprocessable Entity
 *   - INVALID_SELECTION         → 422 Unprocessable Entity
 *   - BALLOT_ALREADY_CONFIRMED  → 409 Conflict
 *   - NO_SELECTION_PENDING      → 422 Unprocessable Entity
 *
 * Following the voter-registration / identity-auth precedent, the controller
 * translates the domain/application errors into these interface-layer
 * {@link AppError}s carrying codes that are intentionally outside the foundation
 * {@link ErrorCode} union. The foundation GlobalExceptionFilter resolves them
 * additively via its `EXTENDED_CODE_TO_STATUS` map (extended minimally for this
 * unit — see the filter), so we emit the api-spec codes/status without changing
 * the foundation error enum. POLL_CLOSED / INVALID_SELECTION / NO_SELECTION_PENDING
 * in particular MUST be remapped because their domain/application sources carry
 * VALIDATION (400) while the api-spec requires 422.
 *
 * Interface layer — depends only on the foundation domain primitives.
 */
import { AppError, type AppErrorOptions, type ErrorCode } from "../../../../core/domain";

/** Unit-specific semantic error codes surfaced by the ballot-voting interface. */
export const BallotVotingErrorCode = {
  /** Poll is not open (not opened yet / already closed) — HTTP 422. */
  POLL_CLOSED: "POLL_CLOSED",
  /** Selections violate the ballot rules — HTTP 422. */
  INVALID_SELECTION: "INVALID_SELECTION",
  /** Ballot already confirmed (mutation rejected) — HTTP 409. */
  BALLOT_ALREADY_CONFIRMED: "BALLOT_ALREADY_CONFIRMED",
  /** No draft selections present to review/confirm — HTTP 422. */
  NO_SELECTION_PENDING: "NO_SELECTION_PENDING",
} as const;

/**
 * Voting is not open for the election (api-spec.md: 422, code `POLL_CLOSED`).
 * The `code` is intentionally outside the foundation {@link ErrorCode} union
 * (resolved by the filter's additive map) and the status (422) deliberately
 * differs from the application error's VALIDATION (400).
 */
export class PollClosedHttpError extends AppError {
  constructor(
    message = "หีบเลือกตั้งยังไม่เปิดหรือปิดแล้ว",
    options: AppErrorOptions = {},
  ) {
    super(BallotVotingErrorCode.POLL_CLOSED as unknown as ErrorCode, message, options);
  }
}

/**
 * The voter's selections violate the ballot rules (api-spec.md: 422, code
 * `INVALID_SELECTION`). The `code` is intentionally outside the foundation
 * {@link ErrorCode} union (resolved by the filter's additive map) and the status
 * (422) deliberately differs from the domain error's VALIDATION (400).
 */
export class InvalidSelectionHttpError extends AppError {
  constructor(
    message = "ตัวเลือกในบัตรไม่ถูกต้องตามกติกา",
    options: AppErrorOptions = {},
  ) {
    super(BallotVotingErrorCode.INVALID_SELECTION as unknown as ErrorCode, message, options);
  }
}

/**
 * A mutation was attempted on an already-confirmed ballot (api-spec.md: 409,
 * code `BALLOT_ALREADY_CONFIRMED`). The `code` is intentionally outside the
 * foundation {@link ErrorCode} union (resolved by the filter's additive map).
 */
export class BallotAlreadyConfirmedHttpError extends AppError {
  constructor(
    message = "บัตรได้รับการยืนยันแล้ว ไม่สามารถแก้ไขได้",
    options: AppErrorOptions = {},
  ) {
    super(
      BallotVotingErrorCode.BALLOT_ALREADY_CONFIRMED as unknown as ErrorCode,
      message,
      options,
    );
  }
}

/**
 * No draft selections are present to review/confirm (api-spec.md: 422, code
 * `NO_SELECTION_PENDING`). The `code` is intentionally outside the foundation
 * {@link ErrorCode} union (resolved by the filter's additive map) and the status
 * (422) deliberately differs from the application error's VALIDATION (400).
 */
export class NoSelectionPendingHttpError extends AppError {
  constructor(
    message = "ยังไม่มีตัวเลือกที่บันทึกไว้สำหรับยืนยัน",
    options: AppErrorOptions = {},
  ) {
    super(BallotVotingErrorCode.NO_SELECTION_PENDING as unknown as ErrorCode, message, options);
  }
}
