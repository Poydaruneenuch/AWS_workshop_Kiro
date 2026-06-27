import type { ApiErrorCode, ErrorDetail, ErrorEnvelope } from "./types";

/**
 * Typed error thrown by the API client. Carries the semantic `code`, the
 * HTTP `status`, optional field `details`, and the `requestId` for log
 * correlation — mirroring the backend error envelope (api-spec.md).
 */
export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  readonly details?: ErrorDetail[];
  readonly requestId?: string;

  constructor(params: {
    code: ApiErrorCode;
    message: string;
    status: number;
    details?: ErrorDetail[];
    requestId?: string;
  }) {
    super(params.message);
    this.name = "ApiError";
    this.code = params.code;
    this.status = params.status;
    this.details = params.details;
    this.requestId = params.requestId;
    // Restore prototype chain (TS targeting ES2022 class extends Error).
    Object.setPrototypeOf(this, ApiError.prototype);
  }

  /** Builds an ApiError from a parsed error envelope and HTTP status. */
  static fromEnvelope(envelope: ErrorEnvelope, status: number): ApiError {
    const { code, message, details, requestId } = envelope.error;
    return new ApiError({ code, message, status, details, requestId });
  }

  /** Fallback for responses that are not a recognizable error envelope. */
  static fromStatus(status: number, statusText: string, requestId?: string): ApiError {
    return new ApiError({
      code: status >= 500 ? "INTERNAL_ERROR" : "UNKNOWN_ERROR",
      message: statusText || `Request failed with status ${status}`,
      status,
      requestId,
    });
  }

  /** True when the failure is a network/transport error (status 0). */
  get isNetworkError(): boolean {
    return this.status === 0;
  }
}
