/**
 * Correlation / request id helpers (interface layer, cross-cutting).
 *
 * A correlation id ties together every log line, the response envelope
 * `meta.requestId`, and the error envelope `error.requestId` for a single
 * request. The {@link CorrelationIdMiddleware} resolves it once per request and
 * stashes it on the request object; the interceptor and exception filter read
 * it back via {@link getRequestId}.
 *
 * Pure helpers (no framework import) so they are trivially unit/property
 * testable. Request/response are typed structurally to avoid coupling the
 * interface layer to a specific HTTP engine.
 */
import { randomUUID } from "node:crypto";

/** Header carrying the correlation id across services / through the client. */
export const CORRELATION_ID_HEADER = "x-correlation-id";

/** Property under which the resolved request id is stored on the request. */
export const REQUEST_ID_PROPERTY = "correlationId";

/** RFC 4122 UUID (versions 1–8) matcher, case-insensitive. */
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** True when `value` is a syntactically valid UUID string. */
export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

/**
 * Resolve the request id for a request: reuse an incoming UUID (so a correlation
 * id propagated by an upstream caller survives), otherwise mint a fresh v4 UUID.
 * Guarantees the returned value is always a valid UUID.
 */
export function resolveRequestId(candidate?: unknown): string {
  if (Array.isArray(candidate)) {
    return resolveRequestId(candidate[0]);
  }
  return isUuid(candidate) ? candidate : randomUUID();
}

/** Minimal structural view of an incoming HTTP request. */
export interface RequestLike {
  headers: Record<string, string | string[] | undefined>;
  [REQUEST_ID_PROPERTY]?: string;
}

/** Minimal structural view of an outgoing HTTP response. */
export interface ResponseLike {
  setHeader(name: string, value: string): void;
}

/** Read the resolved request id previously attached to the request (if any). */
export function getRequestId(request: RequestLike | undefined): string | undefined {
  return request?.[REQUEST_ID_PROPERTY];
}

/** Attach the resolved request id to the request object. */
export function setRequestId(request: RequestLike, requestId: string): void {
  request[REQUEST_ID_PROPERTY] = requestId;
}
