/**
 * GlobalExceptionFilter — maps thrown errors to the standard error envelope
 * `{ error: { code, message, details, requestId } }` (component #4 / api-spec.md).
 *
 * Mapping (AppError class → HTTP status); the emitted `code` is the AppError's
 * own semantic code (api-spec.md: "code มาจาก AppError hierarchy", the interface
 * layer maps only the HTTP status):
 *   ValidationError            → 400
 *   UnauthorizedError          → 401
 *   ForbiddenError             → 403
 *   NotFoundError              → 404
 *   ConflictError              → 409
 *   DependencyUnavailableError → 503
 *   (any other / uncaught)     → 500 INTERNAL_ERROR
 *
 * Unit-specific semantic codes (carried on an {@link AppError} whose `code` is
 * outside the foundation {@link ErrorCode} enum) are mapped additively via
 * {@link EXTENDED_CODE_TO_STATUS} — currently the identity-auth flow
 * (api-spec.md): `ACCOUNT_LOCKED` → 423 Locked, `OTP_EXPIRED` → 410 Gone. The
 * additive lookup never overrides the foundation mappings above.
 *
 * NestJS `HttpException`s keep their own status; everything else is treated as an
 * unexpected 500 and its message is not leaked to the client.
 *
 * An `HttpException` MAY additionally carry an explicit semantic `code` (and
 * `details`) in its response-body object — `new HttpException({ code, message,
 * details }, status)` — which is honored verbatim. Unit interface layers use
 * this to surface documented codes the foundation enum does not own (e.g.
 * counting-results `POLL_OPEN` / `THRESHOLD_NOT_MET` / `INVALID_DLEQ_PROOF` /
 * `KEY_UNAVAILABLE`, api-spec.md) without changing any domain error's own
 * foundation `code`. Built-in Nest exceptions carry no such field, so existing
 * behaviour is unchanged.
 */
import {
  Catch,
  HttpException,
  HttpStatus,
  Inject,
  Optional,
  type ArgumentsHost,
  type ExceptionFilter,
} from "@nestjs/common";

import { AppError, ErrorCode } from "../../domain/app-error";
import type { ErrorDetails } from "../../domain/app-error";
import type { Logger } from "@election/shared-types";
import { LOGGER } from "../../infrastructure/logging/logging.tokens";
import { getRequestId, resolveRequestId, type RequestLike } from "./correlation-id";

/** Serialized error envelope body. */
interface ErrorEnvelope {
  error: {
    code: string;
    message: string;
    requestId: string;
    details?: unknown;
  };
}

/** Structural view of the response object (Express-compatible). */
interface JsonResponse {
  status(code: number): JsonResponse;
  json(body: unknown): unknown;
}

/** AppError semantic code → HTTP status. */
const CODE_TO_STATUS: Record<ErrorCode, number> = {
  [ErrorCode.VALIDATION]: HttpStatus.BAD_REQUEST,
  [ErrorCode.UNAUTHORIZED]: HttpStatus.UNAUTHORIZED,
  [ErrorCode.FORBIDDEN]: HttpStatus.FORBIDDEN,
  [ErrorCode.NOT_FOUND]: HttpStatus.NOT_FOUND,
  [ErrorCode.CONFLICT]: HttpStatus.CONFLICT,
  [ErrorCode.DEPENDENCY_UNAVAILABLE]: HttpStatus.SERVICE_UNAVAILABLE,
  [ErrorCode.INTERNAL]: HttpStatus.INTERNAL_SERVER_ERROR,
};

/**
 * Additive, unit-specific semantic-code → HTTP-status mappings (api-spec.md).
 *
 * Domain units may carry an {@link AppError} whose `code` is outside the
 * foundation {@link ErrorCode} enum. Those codes are resolved here AFTER the
 * foundation {@link CODE_TO_STATUS} lookup, so this map can only ADD new codes —
 * it never changes an existing foundation mapping. Kept `Record<string, number>`
 * precisely because these codes are not part of the closed {@link ErrorCode}
 * union.
 *
 * identity-auth (api-spec.md — Error Mapping):
 *   - `ACCOUNT_LOCKED` → 423 Locked
 *   - `OTP_EXPIRED`    → 410 Gone
 *
 * voter-registration (api-spec.md — Error Mapping เพิ่มเติม):
 *   - `NOT_ELIGIBLE`        → 403 Forbidden
 *   - `ALREADY_REGISTERED`  → 409 Conflict
 *   - `REGISTRATION_CLOSED` → 422 Unprocessable Entity
 *
 * ballot-voting (api-spec.md — Error Mapping เพิ่มเติม):
 *   - `POLL_CLOSED`               → 422 Unprocessable Entity
 *   - `INVALID_SELECTION`         → 422 Unprocessable Entity
 *   - `BALLOT_ALREADY_CONFIRMED`  → 409 Conflict
 *   - `NO_SELECTION_PENDING`      → 422 Unprocessable Entity
 */
const EXTENDED_CODE_TO_STATUS: Record<string, number> = {
  // 423 Locked / 410 Gone are not in this NestJS HttpStatus enum, so use the
  // numeric statuses directly (RFC 4918 §11.3 / RFC 7231 §6.5.9).
  ACCOUNT_LOCKED: 423,
  OTP_EXPIRED: 410,
  // voter-registration: NOT_ELIGIBLE/ALREADY_REGISTERED reaffirm 403/409, while
  // REGISTRATION_CLOSED maps to 422 (distinct from the domain CONFLICT/409).
  NOT_ELIGIBLE: HttpStatus.FORBIDDEN,
  ALREADY_REGISTERED: HttpStatus.CONFLICT,
  REGISTRATION_CLOSED: HttpStatus.UNPROCESSABLE_ENTITY,
  // ballot-voting: POLL_CLOSED/INVALID_SELECTION/NO_SELECTION_PENDING map to 422
  // (distinct from the domain/application VALIDATION/400), while
  // BALLOT_ALREADY_CONFIRMED reaffirms 409 (the domain CONFLICT).
  POLL_CLOSED: HttpStatus.UNPROCESSABLE_ENTITY,
  INVALID_SELECTION: HttpStatus.UNPROCESSABLE_ENTITY,
  BALLOT_ALREADY_CONFIRMED: HttpStatus.CONFLICT,
  NO_SELECTION_PENDING: HttpStatus.UNPROCESSABLE_ENTITY,
};

/** HTTP status → semantic code for framework `HttpException`s. */
const STATUS_TO_CODE: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: ErrorCode.VALIDATION,
  [HttpStatus.UNAUTHORIZED]: ErrorCode.UNAUTHORIZED,
  [HttpStatus.FORBIDDEN]: ErrorCode.FORBIDDEN,
  [HttpStatus.NOT_FOUND]: ErrorCode.NOT_FOUND,
  [HttpStatus.CONFLICT]: ErrorCode.CONFLICT,
  [HttpStatus.SERVICE_UNAVAILABLE]: ErrorCode.DEPENDENCY_UNAVAILABLE,
};

interface MappedError {
  status: number;
  code: string;
  message: string;
  details?: unknown;
  /** Underlying error for diagnostics/logging (never serialized to clients). */
  cause: unknown;
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  constructor(@Optional() @Inject(LOGGER) private readonly logger?: Logger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<RequestLike>();
    const response = http.getResponse<JsonResponse>();
    const requestId = getRequestId(request) ?? resolveRequestId();

    const mapped = this.mapException(exception);

    const body: ErrorEnvelope = {
      error: {
        code: mapped.code,
        message: mapped.message,
        requestId,
        ...(mapped.details === undefined ? {} : { details: mapped.details }),
      },
    };

    this.log(mapped, requestId);
    response.status(mapped.status).json(body);
  }

  private mapException(exception: unknown): MappedError {
    if (exception instanceof AppError) {
      return {
        // Foundation enum first; fall back to additive unit-specific codes
        // (e.g. identity-auth ACCOUNT_LOCKED → 423, OTP_EXPIRED → 410).
        status:
          CODE_TO_STATUS[exception.code] ??
          EXTENDED_CODE_TO_STATUS[exception.code] ??
          HttpStatus.INTERNAL_SERVER_ERROR,
        code: exception.code,
        message: exception.message,
        details: exception.details as ErrorDetails | undefined,
        cause: exception,
      };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const { message, details, code } = extractHttpExceptionBody(exception);
      return {
        status,
        // A unit-specific HttpException MAY carry an explicit semantic `code` in
        // its response body (e.g. counting-results POLL_OPEN / THRESHOLD_NOT_MET
        // / INVALID_DLEQ_PROOF / KEY_UNAVAILABLE — api-spec.md). Honor it when
        // present; otherwise fall back to the status-derived code. Existing
        // HttpExceptions carry no top-level `code`, so this is purely additive.
        code: code ?? STATUS_TO_CODE[status] ?? `HTTP_${status}`,
        message,
        details,
        cause: exception,
      };
    }

    // Unknown / uncaught — never leak internal details to the client.
    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      code: ErrorCode.INTERNAL,
      message: "Internal server error",
      cause: exception,
    };
  }

  private log(mapped: MappedError, requestId: string): void {
    if (this.logger === undefined) {
      return;
    }
    const context = { requestId, code: mapped.code, status: mapped.status };
    if (mapped.status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(stringifyCause(mapped.cause, mapped.message), context);
    } else {
      this.logger.warn(mapped.message, context);
    }
  }
}

/**
 * Pull a human message + optional details + optional explicit semantic `code`
 * out of a NestJS `HttpException`. The `code` / `details` fields are read
 * additively from the response-body object when present (unit controllers may
 * throw `new HttpException({ code, message, details }, status)` to surface a
 * documented semantic code); built-in Nest exceptions carry neither, so their
 * behaviour is unchanged.
 */
function extractHttpExceptionBody(exception: HttpException): {
  message: string;
  details?: unknown;
  code?: string;
} {
  const payload = exception.getResponse();
  if (typeof payload === "string") {
    return { message: payload };
  }
  if (typeof payload === "object" && payload !== null) {
    const record = payload as Record<string, unknown>;
    const rawMessage = record.message ?? exception.message;
    const message = Array.isArray(rawMessage)
      ? rawMessage.join(", ")
      : String(rawMessage);
    const code = typeof record.code === "string" ? record.code : undefined;
    const details = record.details ?? (Array.isArray(rawMessage) ? rawMessage : undefined);
    return {
      message,
      ...(details === undefined ? {} : { details }),
      ...(code === undefined ? {} : { code }),
    };
  }
  return { message: exception.message };
}

/** Best-effort message extraction from an unknown thrown value (for logs). */
function stringifyCause(cause: unknown, fallback: string): string {
  if (cause instanceof Error) {
    return cause.stack ?? cause.message;
  }
  return fallback;
}
