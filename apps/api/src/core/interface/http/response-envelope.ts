/**
 * Response envelope — pure helpers (interface layer).
 *
 * Defines the success envelope contract from api-spec.md:
 *   { data, meta: { requestId, timestamp } }                  (single resource)
 *   { data: [...], meta: { requestId, page, pageSize, total } } (paginated list)
 *
 * The wrapping logic is kept as pure functions (no framework import) so it can
 * be exercised directly by correctness property P2 (envelope round-trip) and
 * reused by {@link ResponseEnvelopeInterceptor}.
 */
import { isUuid, resolveRequestId } from "./correlation-id";

export { isUuid } from "./correlation-id";

/** Pagination metadata appended to the envelope for list responses. */
export interface PaginationMeta {
  readonly page: number;
  readonly pageSize: number;
  readonly total: number;
}

/** Envelope `meta` block. `requestId` is always a UUID; pagination is optional. */
export interface EnvelopeMeta {
  readonly requestId: string;
  readonly timestamp: string;
  readonly page?: number;
  readonly pageSize?: number;
  readonly total?: number;
}

/** Success response envelope wrapping an arbitrary `data` payload. */
export interface Envelope<T> {
  readonly data: T;
  readonly meta: EnvelopeMeta;
}

/** Context required to build an envelope's `meta`. */
export interface EnvelopeContext {
  /** Resolved request id; if absent or not a UUID, a fresh UUID is minted. */
  readonly requestId?: string;
  /** ISO-8601 timestamp; defaults to `now`. Injectable for deterministic tests. */
  readonly timestamp?: string;
  /** Pagination metadata for list responses (meta passthrough). */
  readonly pagination?: PaginationMeta;
}

const PAGINATED = Symbol.for("election.core.paginated");

/** Tagged list payload signalling the interceptor to attach pagination meta. */
export interface PaginatedPayload<T> {
  readonly [PAGINATED]: true;
  readonly items: readonly T[];
  readonly pagination: PaginationMeta;
}

/** Wrap list items + pagination so the interceptor emits pagination meta. */
export function paginated<T>(
  items: readonly T[],
  pagination: PaginationMeta,
): PaginatedPayload<T> {
  return { [PAGINATED]: true, items, pagination };
}

/** Type guard for {@link PaginatedPayload}. */
export function isPaginated<T = unknown>(value: unknown): value is PaginatedPayload<T> {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as Record<symbol, unknown>)[PAGINATED] === true
  );
}

/** Build the envelope `meta`, guaranteeing a UUID `requestId`. */
export function buildMeta(context: EnvelopeContext = {}): EnvelopeMeta {
  const meta: EnvelopeMeta = {
    requestId: resolveRequestId(context.requestId),
    timestamp: context.timestamp ?? new Date().toISOString(),
    ...(context.pagination === undefined
      ? {}
      : {
          page: context.pagination.page,
          pageSize: context.pagination.pageSize,
          total: context.pagination.total,
        }),
  };
  return meta;
}

/** Wrap any `data` value in the success envelope. */
export function wrapEnvelope<T>(data: T, context: EnvelopeContext = {}): Envelope<T> {
  return { data, meta: buildMeta(context) };
}

/** Unwrap an envelope back to its `data` payload (inverse of {@link wrapEnvelope}). */
export function unwrapEnvelope<T>(envelope: Envelope<T>): T {
  return envelope.data;
}

/** True when `value` already looks like a fully-formed success envelope. */
export function isEnvelope(value: unknown): value is Envelope<unknown> {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as { data?: unknown; meta?: { requestId?: unknown } };
  return (
    "data" in candidate &&
    typeof candidate.meta === "object" &&
    candidate.meta !== null &&
    isUuid(candidate.meta.requestId)
  );
}
