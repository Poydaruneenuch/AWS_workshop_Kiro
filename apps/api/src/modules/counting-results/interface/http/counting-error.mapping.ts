/**
 * counting-results interface-layer error mapping (api-spec.md — Error Mapping).
 *
 * The counting-results domain / application errors carry GENERIC foundation
 * {@link ErrorCode}s (e.g. {@link ClosedPollRequiredError} → `VALIDATION_ERROR`,
 * {@link ThresholdKeyUnavailableError} → `DEPENDENCY_UNAVAILABLE`), and the
 * foundation {@link GlobalExceptionFilter} maps purely by that code. The
 * api-spec, however, requires UNIT-SPECIFIC HTTP statuses + semantic codes:
 *
 *   | error                       | HTTP | code              |
 *   |-----------------------------|------|-------------------|
 *   | ClosedPollRequiredError     | 422  | POLL_OPEN         |
 *   | ThresholdNotMetError        | 422  | THRESHOLD_NOT_MET |
 *   | InvalidDleqProofError       | 422  | INVALID_DLEQ_PROOF|
 *   | ThresholdKeyUnavailableError| 503  | KEY_UNAVAILABLE   |
 *   | ResultsNotPublishedError    | 404  | NOT_FOUND         |
 *   | NotFoundError               | 404  | NOT_FOUND         |
 *
 * Rather than mutate the (Wave 1–5, frozen) domain errors, this mapping lives in
 * the interface layer: it translates a known counting {@link AppError} into a
 * NestJS {@link HttpException} whose response body carries the documented
 * `{ code, message, details }`. The foundation {@link GlobalExceptionFilter}
 * honors that explicit `code` additively (it falls back to the status-derived
 * code only when absent), so existing units' error behaviour is untouched.
 *
 * Any error NOT in the table above is returned to the caller UNCHANGED so the
 * foundation filter maps it by its own foundation code (e.g. `ConflictError` →
 * 409 for an idempotent / already-decrypted conflict, `NotFoundError` for a
 * missing tally session → 404).
 *
 * Interface layer: importing NestJS + the application/domain error types is allowed.
 */
import { HttpException, HttpStatus } from "@nestjs/common";

import { AppError, NotFoundError } from "../../../../core/domain";
import {
  ClosedPollRequiredError,
  InvalidDleqProofError,
  ResultsNotPublishedError,
  ThresholdKeyUnavailableError,
  ThresholdNotMetError,
} from "../../application";

/** Documented unit-specific semantic codes (api-spec.md). */
const POLL_OPEN = "POLL_OPEN";
const THRESHOLD_NOT_MET = "THRESHOLD_NOT_MET";
const INVALID_DLEQ_PROOF = "INVALID_DLEQ_PROOF";
const KEY_UNAVAILABLE = "KEY_UNAVAILABLE";
const NOT_FOUND = "NOT_FOUND";

/** Builds the explicit-`code` HttpException the GlobalExceptionFilter renders. */
function httpError(status: number, code: string, error: AppError): HttpException {
  return new HttpException(
    {
      code,
      message: error.message,
      ...(error.details === undefined ? {} : { details: error.details }),
    },
    status,
  );
}

/**
 * Translates a counting-results {@link AppError} to the api-spec HTTP outcome.
 * Returns an {@link HttpException} (explicit status + semantic code) for the
 * documented unit-specific errors; otherwise returns the original error so the
 * foundation filter maps it by its foundation code.
 */
export function toCountingHttpError(error: AppError): AppError | HttpException {
  if (error instanceof ClosedPollRequiredError) {
    return httpError(HttpStatus.UNPROCESSABLE_ENTITY, POLL_OPEN, error);
  }
  if (error instanceof ThresholdNotMetError) {
    return httpError(HttpStatus.UNPROCESSABLE_ENTITY, THRESHOLD_NOT_MET, error);
  }
  if (error instanceof InvalidDleqProofError) {
    return httpError(HttpStatus.UNPROCESSABLE_ENTITY, INVALID_DLEQ_PROOF, error);
  }
  if (error instanceof ThresholdKeyUnavailableError) {
    return httpError(HttpStatus.SERVICE_UNAVAILABLE, KEY_UNAVAILABLE, error);
  }
  if (error instanceof ResultsNotPublishedError || error instanceof NotFoundError) {
    return httpError(HttpStatus.NOT_FOUND, NOT_FOUND, error);
  }
  // Not a documented unit-specific error — let the foundation filter map it by
  // its foundation code (e.g. ConflictError → 409, ValidationError → 400).
  return error;
}
