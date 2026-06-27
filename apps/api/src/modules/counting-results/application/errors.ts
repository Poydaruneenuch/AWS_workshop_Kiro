/**
 * counting-results application errors.
 *
 * Orchestration-level failures the use cases raise that the domain layer does
 * not own. They extend the foundation {@link AppError} hierarchy; the interface
 * layer (task 6.1) maps them to HTTP additively:
 *   - {@link ThresholdKeyUnavailableError} → 503 (KEY_UNAVAILABLE)
 *
 * Threshold / DLEQ / poll-close failures REUSE the domain errors
 * (`ThresholdNotMetError`, `InvalidDleqProofError`, `ClosedPollRequiredError`,
 * `ResultsNotPublishedError`); this module does not redefine them.
 *
 * User-facing messages are in Thai (codes/identifiers stay English).
 * Pure TypeScript — no framework / IO imports.
 */
import { AppError, AppErrorOptions, ErrorCode } from "../../../core/domain";

/**
 * The election threshold key has not been generated yet — the
 * {@link ElectionKeyLifecyclePort} returned `null`. Without the published share
 * public points the use cases cannot verify DLEQ proofs or combine partials, so
 * they fail closed (maps to HTTP 503, KEY_UNAVAILABLE).
 */
export class ThresholdKeyUnavailableError extends AppError {
  constructor(
    message = "ยังไม่มีกุญแจ threshold ของการเลือกตั้งนี้ (ยังไม่ได้สร้าง key)",
    options: AppErrorOptions = {},
  ) {
    super(ErrorCode.DEPENDENCY_UNAVAILABLE, message, options);
  }
}
