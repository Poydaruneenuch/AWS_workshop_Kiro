/**
 * Wire contracts for the backend API, mirroring the foundation api-spec.md
 * conventions (response envelope + error shape). The API client unwraps these
 * so callers work with plain `data`.
 */

/** Metadata attached to every success response. */
export interface ResponseMeta {
  readonly requestId: string;
  readonly timestamp?: string;
  /** Present on paginated list responses. */
  readonly page?: number;
  readonly pageSize?: number;
  readonly total?: number;
  readonly [key: string]: unknown;
}

/** Success envelope: `{ data, meta }`. */
export interface SuccessEnvelope<TData> {
  readonly data: TData;
  readonly meta: ResponseMeta;
}

/** A single field-level validation issue (api-spec.md error `details`). */
export interface ErrorDetail {
  readonly field: string;
  readonly issue: string;
}

/** Error body shape: `{ error: { code, message, details, requestId } }`. */
export interface ErrorEnvelope {
  readonly error: {
    readonly code: string;
    readonly message: string;
    readonly details?: ErrorDetail[];
    readonly requestId?: string;
  };
}

/**
 * Semantic error codes from the AppError → HTTP mapping (api-spec.md).
 * Kept as a union for ergonomics while still accepting unknown future codes.
 */
export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "DEPENDENCY_UNAVAILABLE"
  | "INTERNAL_ERROR"
  | (string & NonNullable<unknown>);

/** Type guard distinguishing an error envelope from a success envelope. */
export function isErrorEnvelope(value: unknown): value is ErrorEnvelope {
  return (
    typeof value === "object" &&
    value !== null &&
    "error" in value &&
    typeof (value as ErrorEnvelope).error === "object" &&
    (value as ErrorEnvelope).error !== null &&
    typeof (value as ErrorEnvelope).error.code === "string"
  );
}

/** Type guard for a well-formed success envelope. */
export function isSuccessEnvelope<TData = unknown>(
  value: unknown,
): value is SuccessEnvelope<TData> {
  return typeof value === "object" && value !== null && "data" in value;
}
