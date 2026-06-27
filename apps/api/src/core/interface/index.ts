/**
 * core/interface — inbound adapters (NestJS) for cross-cutting HTTP concerns
 * (component #4: Error & Response Handling).
 *
 * Exposes the correlation-id middleware, response-envelope interceptor, global
 * exception filter, and zod validation pipe used by every domain module, plus
 * the pure envelope/correlation helpers (also exercised by correctness P2).
 */
export {
  CORRELATION_ID_HEADER,
  REQUEST_ID_PROPERTY,
  isUuid,
  resolveRequestId,
  getRequestId,
  setRequestId,
  type RequestLike,
  type ResponseLike,
} from "./http/correlation-id";
export { CorrelationIdMiddleware } from "./http/correlation-id.middleware";
export {
  wrapEnvelope,
  unwrapEnvelope,
  buildMeta,
  isEnvelope,
  isPaginated,
  paginated,
  type Envelope,
  type EnvelopeMeta,
  type EnvelopeContext,
  type PaginationMeta,
  type PaginatedPayload,
} from "./http/response-envelope";
export { ResponseEnvelopeInterceptor } from "./http/response-envelope.interceptor";
export { GlobalExceptionFilter } from "./http/global-exception.filter";
export { ZodValidationPipe, toFieldIssues, type FieldIssue } from "./http/zod-validation.pipe";
