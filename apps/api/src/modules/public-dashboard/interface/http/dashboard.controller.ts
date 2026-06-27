/**
 * DashboardController (modules/public-dashboard/interface) — the PUBLIC,
 * read-only dashboard surface (api-spec.md, base `/api/v1/dashboard`):
 *
 *   GET /:electionId/results  (public)      → GetDashboardResults  (JSON envelope)
 *   GET /:electionId/stream   (public, SSE) → SubscribeResultsStream (`text/event-stream`)
 *
 * Both endpoints carry NO guards — public transparency for media / observers /
 * citizens (US-022). Every payload is the identity-free {@link PublicResultsView}
 * produced by the domain projector whitelist (no PII / ballot content /
 * voteToken — P-PD2).
 *
 * ## Envelope handling (important)
 * The JSON `results` endpoint is wrapped by the foundation
 * {@link ResponseEnvelopeInterceptor} (applied at the method level) → `{ data, meta }`.
 * The SSE `stream` endpoint is deliberately NOT wrapped at the class level and
 * emits raw {@link MessageEvent}s that Nest serializes verbatim — mirrors the
 * election-admin MonitorController convention.
 *
 * ## Caching (D3-6)
 * `results` sets a short `Cache-Control: public, max-age, stale-while-revalidate`
 * so a CDN / edge tier can absorb the high-traffic public read without hitting
 * the origin on every request — while the `counting.results.published` →
 * RefreshResultsProjection path keeps the projection fresh so the window stays
 * small.
 *
 * ## Error mapping
 * {@link ResultsNotAvailableError} extends the foundation `NotFoundError`, so the
 * foundation {@link GlobalExceptionFilter} maps it to 404 automatically — no
 * unit-specific mapping table is needed (api-spec.md).
 *
 * ## SSE Observable bridge
 * `stream` adapts the callback-style {@link ResultsStreamPublisher} (via
 * {@link SubscribeResultsStream}) into an RxJS `Observable<MessageEvent>`:
 *   - on subscribe it opens the subscription, emits the current snapshot
 *     immediately as a `results` event (if published), and registers a listener
 *     that pushes every subsequent refreshed snapshot as a `results` event;
 *   - a periodic `heartbeat` event keeps the connection alive past idle timeouts;
 *   - the teardown function (run on client disconnect / completion) clears the
 *     heartbeat interval AND unsubscribes the publisher subscription, so a
 *     disconnected client leaks nothing.
 *
 * Interface layer: may import NestJS + the application use cases/ports; it does
 * not reach into domain internals.
 */
import {
  Controller,
  Get,
  Header,
  Inject,
  Param,
  Sse,
  UseFilters,
  UseInterceptors,
  type MessageEvent,
} from "@nestjs/common";
import { Observable } from "rxjs";
import type { Clock, Subscription } from "@election/shared-types";

import { CLOCK } from "../../../../core/infrastructure/audit/audit.tokens";
import {
  GlobalExceptionFilter,
  ResponseEnvelopeInterceptor,
  ZodValidationPipe,
} from "../../../../core/interface";
import {
  GetDashboardResults,
  SubscribeResultsStream,
  type ResultsStreamListener,
} from "../../application";
import type { PublicResultsView } from "../../domain";
import {
  DASHBOARD_STREAM_OPTIONS,
  type DashboardStreamOptions,
} from "./dashboard.tokens";
import { ElectionIdParamSchema, type ElectionIdParamDto } from "./dto/dashboard.dto";

/**
 * CDN/edge Cache-Control for the public `results` snapshot (D3-6): a short
 * `max-age` keeps the origin off the hot path while `stale-while-revalidate`
 * lets the edge serve a slightly-stale copy during a background refresh.
 */
const RESULTS_CACHE_CONTROL = "public, max-age=5, stale-while-revalidate=30";

@Controller("dashboard")
@UseFilters(GlobalExceptionFilter)
export class DashboardController {
  constructor(
    @Inject(GetDashboardResults)
    private readonly getDashboardResults: GetDashboardResults,
    @Inject(SubscribeResultsStream)
    private readonly subscribeResultsStream: SubscribeResultsStream,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(DASHBOARD_STREAM_OPTIONS)
    private readonly streamOptions: DashboardStreamOptions,
  ) {}

  /**
   * PUBLIC read of an election's public dashboard snapshot (US-022.1/US-022.2):
   * governor citywide + per-district council + turnout / no-vote + verification
   * ref. Returned UNWRAPPED — the {@link ResponseEnvelopeInterceptor} wraps it as
   * `{ data, meta }`. 404 NOT_FOUND when results are not published yet
   * ({@link ResultsNotAvailableError}, fail-closed). Sets a CDN Cache-Control so
   * the edge can cache the snapshot (D3-6).
   */
  @Get(":electionId/results")
  @Header("Cache-Control", RESULTS_CACHE_CONTROL)
  @UseInterceptors(ResponseEnvelopeInterceptor)
  async results(
    @Param(new ZodValidationPipe(ElectionIdParamSchema)) params: ElectionIdParamDto,
  ): Promise<PublicResultsView> {
    const result = await this.getDashboardResults.execute({
      electionId: params.electionId,
    });
    if (result.isErr()) {
      throw result.error;
    }
    return result.value;
  }

  /**
   * PUBLIC Server-Sent Events stream of the public snapshot (US-022.3). On
   * connect it emits the current snapshot immediately (event `results`) if
   * published, then pushes every subsequent refreshed snapshot (driven by
   * `counting.results.published` → RefreshResultsProjection → publisher), plus a
   * periodic `heartbeat`. Raw SSE — NOT wrapped by the envelope interceptor.
   * Never reveals pre-publication data: with no published results the stream
   * stays open and silent (apart from heartbeats) until the first refresh (D3-8).
   */
  @Sse(":electionId/stream")
  stream(
    @Param(new ZodValidationPipe(ElectionIdParamSchema)) params: ElectionIdParamDto,
  ): Observable<MessageEvent> {
    const { electionId } = params;

    return new Observable<MessageEvent>((subscriber) => {
      let subscription: Subscription | undefined;
      let torndown = false;

      // Each refreshed snapshot is pushed to the client as a `results` event.
      const listener: ResultsStreamListener = (view: PublicResultsView): void => {
        subscriber.next({ type: "results", data: view });
      };

      // Open the subscription + emit the current snapshot immediately (if any).
      void this.subscribeResultsStream
        .execute({ electionId, listener })
        .then((opened) => {
          if (torndown) {
            // Client disconnected before the subscription resolved — tear down now.
            opened.subscription.unsubscribe();
            return;
          }
          subscription = opened.subscription;
          if (opened.snapshot !== null) {
            subscriber.next({ type: "results", data: opened.snapshot });
          }
        })
        .catch((cause: unknown) => {
          subscriber.error(cause);
        });

      // Periodic heartbeat so proxies / browsers don't drop an idle connection.
      const heartbeat = setInterval(() => {
        subscriber.next({
          type: "heartbeat",
          data: { ts: this.clock.now().toISOString() },
        });
      }, this.streamOptions.heartbeatMs);

      // Teardown on client disconnect / completion: stop the heartbeat AND drop
      // the publisher subscription so nothing leaks.
      return () => {
        torndown = true;
        clearInterval(heartbeat);
        subscription?.unsubscribe();
      };
    });
  }
}
