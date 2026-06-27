/**
 * CorrelationIdMiddleware — assigns/propagates a per-request correlation id
 * (component #4, Error & Response Handling). Runs first in the request pipeline
 * so downstream filters, interceptors, and the logger all share one id.
 *
 * Behaviour:
 *  - reuse an incoming `x-correlation-id` header when it is a valid UUID;
 *  - otherwise generate a fresh v4 UUID;
 *  - stash it on the request and echo it back on the response header.
 */
import { Injectable, type NestMiddleware } from "@nestjs/common";

import {
  CORRELATION_ID_HEADER,
  resolveRequestId,
  setRequestId,
  type RequestLike,
  type ResponseLike,
} from "./correlation-id";

@Injectable()
export class CorrelationIdMiddleware implements NestMiddleware {
  use(req: RequestLike, res: ResponseLike, next: (error?: unknown) => void): void {
    const requestId = resolveRequestId(req.headers[CORRELATION_ID_HEADER]);
    setRequestId(req, requestId);
    res.setHeader(CORRELATION_ID_HEADER, requestId);
    next();
  }
}
