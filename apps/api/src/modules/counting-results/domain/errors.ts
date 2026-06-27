/**
 * counting-results domain errors.
 *
 * Extend the foundation {@link AppError} hierarchy with the semantic failures of
 * threshold counting. These are DISTINCT from the pure `@election/crypto`
 * package errors (`ThresholdError` / `DiscreteLogError` / `MalformedProofError`):
 * the crypto package stays independent of the domain hierarchy, and the domain
 * services translate its errors into these domain `AppError`s (fail-closed).
 *
 * The interface layer (task 6.1) maps these to HTTP + the error envelope
 * `{ error: { code, message, details, requestId } }` (additive codes):
 *   - {@link ClosedPollRequiredError} → 409/422 (POLL_OPEN)
 *   - {@link ThresholdNotMetError}    → 422     (THRESHOLD_NOT_MET)
 *   - {@link InvalidDleqProofError}   → 422     (INVALID_DLEQ_PROOF)
 *   - {@link ResultsNotPublishedError}→ 404     (NOT_FOUND)
 *
 * User-facing messages are in Thai (codes/identifiers stay English).
 * Pure TypeScript — no framework / IO imports.
 */
import { AppError, AppErrorOptions, ErrorCode } from "../../../core/domain";

/**
 * Decryption / tally was attempted while the poll is still OPEN. Counting is
 * fail-closed: no plaintext total may be recovered before the poll closes
 * (US-013.1 / P-CR3). The guard rejects every such attempt with this error.
 */
export class ClosedPollRequiredError extends AppError {
  constructor(
    message = "ยังไม่สามารถถอดรหัสนับคะแนนได้ก่อนปิดหีบ (poll ยังเปิดอยู่)",
    options: AppErrorOptions = {},
  ) {
    super(ErrorCode.VALIDATION, message, options);
  }
}

/**
 * Fewer than `k` distinct trustee partial decryptions were supplied, so the
 * tally cannot be recovered. Threshold reconstruction is fail-closed: below the
 * threshold nothing is decrypted (US-013.3 / P-CR1). Duplicate trustee indices
 * (which do not increase the distinct count) are rejected the same way.
 */
export class ThresholdNotMetError extends AppError {
  constructor(
    message = "จำนวน partial decryption ไม่ถึง threshold (ถอดรหัสไม่ได้)",
    options: AppErrorOptions = {},
  ) {
    super(ErrorCode.VALIDATION, message, options);
  }
}

/**
 * A trustee's DLEQ proof failed verification against its published share public
 * key — the partial decryption is not proven to have been formed with the
 * correct share. The combiner is fail-closed: any non-`true` verification (or a
 * missing share public) becomes this error (US-014.3 soundness / P-CR4).
 */
export class InvalidDleqProofError extends AppError {
  constructor(
    message = "DLEQ proof ของ partial decryption ไม่ผ่านการตรวจสอบ",
    options: AppErrorOptions = {},
  ) {
    super(ErrorCode.VALIDATION, message, options);
  }
}

/**
 * Results were requested for an election whose tally has not been published yet
 * (the {@link TallySession} has not reached `PUBLISHED`). Public reads are
 * fail-closed: unpublished results are treated as not found (US-014).
 */
export class ResultsNotPublishedError extends AppError {
  constructor(
    message = "ยังไม่มีการประกาศผลสำหรับการเลือกตั้งนี้",
    options: AppErrorOptions = {},
  ) {
    super(ErrorCode.NOT_FOUND, message, options);
  }
}
