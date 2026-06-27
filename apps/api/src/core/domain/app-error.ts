/**
 * AppError hierarchy — semantic domain errors.
 *
 * Each error carries a stable, machine-readable `code` that the interface layer
 * (GlobalExceptionFilter, task 5.2) maps to an HTTP status + error envelope
 * `{ error: { code, message, details, requestId } }` (see tech.md / api-spec.md).
 *
 * Pure TypeScript — no framework / IO imports. The domain prefers returning
 * `Result<T, AppError>`; ports may throw `DependencyUnavailableError`.
 */

/** Stable semantic error codes surfaced to clients and logs. */
export const ErrorCode = {
  INTERNAL: "INTERNAL_ERROR",
  VALIDATION: "VALIDATION_ERROR",
  UNAUTHORIZED: "UNAUTHORIZED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  CONFLICT: "CONFLICT",
  DEPENDENCY_UNAVAILABLE: "DEPENDENCY_UNAVAILABLE",
} as const;

/** Union of all known semantic error codes. */
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/** Structured, serializable detail payload attached to an {@link AppError}. */
export type ErrorDetails = Record<string, unknown>;

/** Options accepted by every {@link AppError}. */
export interface AppErrorOptions {
  /** Optional structured details (field violations, context, etc.). */
  readonly details?: ErrorDetails;
  /** Underlying cause for diagnostics (not serialized to clients). */
  readonly cause?: unknown;
}

/**
 * Base application error. Carries a semantic {@link ErrorCode} and optional
 * structured details. Extend it for specific failure categories below.
 */
export class AppError extends Error {
  /** Stable, machine-readable semantic code. */
  readonly code: ErrorCode;
  /** Optional structured details for clients / logs. */
  readonly details?: ErrorDetails;

  constructor(code: ErrorCode, message: string, options: AppErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = new.target.name;
    this.code = code;
    this.details = options.details;
    // Restore prototype chain for instanceof checks across transpilation targets.
    Object.setPrototypeOf(this, new.target.prototype);
  }

  /** Type guard usable across module boundaries. */
  static isAppError(value: unknown): value is AppError {
    return value instanceof AppError;
  }

  /** Serializable projection (safe for the error envelope; omits `cause`). */
  toJSON(): { name: string; code: ErrorCode; message: string; details?: ErrorDetails } {
    return {
      name: this.name,
      code: this.code,
      message: this.message,
      ...(this.details === undefined ? {} : { details: this.details }),
    };
  }
}

/** Input failed validation (maps to HTTP 400). */
export class ValidationError extends AppError {
  constructor(message = "Validation failed", options: AppErrorOptions = {}) {
    super(ErrorCode.VALIDATION, message, options);
  }
}

/** Authentication is missing or invalid (maps to HTTP 401). */
export class UnauthorizedError extends AppError {
  constructor(message = "Unauthorized", options: AppErrorOptions = {}) {
    super(ErrorCode.UNAUTHORIZED, message, options);
  }
}

/** Authenticated but not permitted — RBAC denial (maps to HTTP 403). */
export class ForbiddenError extends AppError {
  constructor(message = "Forbidden", options: AppErrorOptions = {}) {
    super(ErrorCode.FORBIDDEN, message, options);
  }
}

/** Requested resource does not exist (maps to HTTP 404). */
export class NotFoundError extends AppError {
  constructor(message = "Not found", options: AppErrorOptions = {}) {
    super(ErrorCode.NOT_FOUND, message, options);
  }
}

/** State conflict — e.g. duplicate / concurrent modification (maps to HTTP 409). */
export class ConflictError extends AppError {
  constructor(message = "Conflict", options: AppErrorOptions = {}) {
    super(ErrorCode.CONFLICT, message, options);
  }
}

/**
 * A required downstream dependency (DB, Redis, KMS, Secrets, OIDC issuer) is
 * unavailable. Ports throw this; the interface layer maps it (typically HTTP 503).
 */
export class DependencyUnavailableError extends AppError {
  constructor(message = "Dependency unavailable", options: AppErrorOptions = {}) {
    super(ErrorCode.DEPENDENCY_UNAVAILABLE, message, options);
  }
}
