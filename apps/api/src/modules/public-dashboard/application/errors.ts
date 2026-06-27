/**
 * public-dashboard application errors.
 *
 * Orchestration-level failures the use cases raise. They extend the foundation
 * {@link AppError} hierarchy; the interface layer maps them to HTTP additively
 * via the foundation GlobalExceptionFilter:
 *   - {@link ResultsNotAvailableError} → 404 (NOT_FOUND)
 *
 * public-dashboard is a read-side / consumer unit, so its only orchestration
 * error is "results not available yet" (fail-closed when the tally has not been
 * published — D3-8). It extends {@link NotFoundError} so it inherits the
 * `NOT_FOUND` code (no special mapping needed).
 *
 * User-facing messages are in Thai (codes / identifiers stay English).
 * Pure TypeScript — no framework / IO imports.
 */
import { AppErrorOptions, NotFoundError } from "../../../core/domain";

/**
 * The election's results are not available yet — no public projection exists
 * because the tally has not been published (the {@link ResultsQuerySourcePort}
 * has not produced a source and nothing has been persisted). The dashboard fails
 * closed rather than revealing partial / pre-publication data (D3-8). Maps to
 * HTTP 404 (NOT_FOUND).
 */
export class ResultsNotAvailableError extends NotFoundError {
  constructor(
    message = "ยังไม่มีผลคะแนนสาธารณะของการเลือกตั้งนี้ (ยังไม่ได้ประกาศผล)",
    options: AppErrorOptions = {},
  ) {
    super(message, options);
  }
}
