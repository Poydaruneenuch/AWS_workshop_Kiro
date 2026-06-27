/**
 * ResponseEnvelopeInterceptor — wraps successful controller results in the
 * standard success envelope `{ data, meta: { requestId, timestamp } }`
 * (component #4 / api-spec.md). Lists returned via {@link paginated} also carry
 * `page`, `pageSize`, `total` in `meta` (pagination passthrough).
 *
 * Already-enveloped values (e.g. from a controller that built its own envelope)
 * pass through untouched to avoid double wrapping.
 */
import {
  Injectable,
  type CallHandler,
  type ExecutionContext,
  type NestInterceptor,
} from "@nestjs/common";
import { map, type Observable } from "rxjs";

import { getRequestId, type RequestLike } from "./correlation-id";
import {
  isEnvelope,
  isPaginated,
  wrapEnvelope,
  type Envelope,
} from "./response-envelope";

@Injectable()
export class ResponseEnvelopeInterceptor<T = unknown>
  implements NestInterceptor<T, Envelope<unknown>>
{
  intercept(
    context: ExecutionContext,
    next: CallHandler<T>,
  ): Observable<Envelope<unknown>> {
    const request = context.switchToHttp().getRequest<RequestLike>();
    const requestId = getRequestId(request);

    return next.handle().pipe(
      map((payload): Envelope<unknown> => {
        if (isEnvelope(payload)) {
          return payload;
        }
        if (isPaginated(payload)) {
          return wrapEnvelope([...payload.items], {
            requestId,
            pagination: payload.pagination,
          });
        }
        return wrapEnvelope(payload, { requestId });
      }),
    );
  }
}
