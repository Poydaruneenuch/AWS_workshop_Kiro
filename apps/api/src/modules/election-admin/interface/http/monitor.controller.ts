/**
 * MonitorController (modules/election-admin/interface) — the real-time election
 * monitor surface (api-spec.md, base `/api/v1/admin`, RBAC EC_ADMIN):
 *
 *   GET monitor/snapshot  → current {@link MonitorSnapshot} (JSON envelope)
 *   GET monitor/stream    → Server-Sent Events push of the snapshot (`monitor`)
 *
 * ## Envelope handling (important)
 * The JSON `snapshot` endpoint is wrapped by the foundation
 * {@link ResponseEnvelopeInterceptor} (applied at the method level) → `{ data, meta }`.
 * The SSE `stream` endpoint is deliberately **NOT** wrapped: the envelope
 * interceptor is not applied at the class level, and the `@Sse` handler emits
 * raw {@link MessageEvent}s (`text/event-stream`) that Nest serializes verbatim.
 * Wrapping the SSE frames would corrupt the event stream, so the interceptor is
 * scoped to the snapshot handler only.
 *
 * ## Election resolution
 * The metrics aggregator is keyed by election. Both endpoints accept an optional
 * `?electionId=`; when omitted they resolve the single `ACTIVE` election via the
 * {@link ElectionRepositoryPort}. With no active election the snapshot 404s and
 * the stream completes immediately (no frames).
 *
 * ## Lifecycle
 * The SSE Observable is driven by `interval(...)` and is unsubscribed by Nest
 * when the client disconnects, so the poll loop stops cleanly.
 */
import { Controller, Get, Inject, Query, Sse, UseFilters, UseGuards, UseInterceptors, type MessageEvent } from "@nestjs/common";
import { concatMap, defer, filter, from, interval, map, startWith, switchMap, type Observable } from "rxjs";

import { NotFoundError, Role } from "../../../../core/domain";
import {
  GlobalExceptionFilter,
  ResponseEnvelopeInterceptor,
  ZodValidationPipe,
} from "../../../../core/interface";
import { AuthGuard, Roles, RolesGuard } from "../../../../core/infrastructure/auth";
import {
  GetMonitorSnapshot,
  type ElectionRepositoryPort,
  type MonitorSnapshot,
} from "../../application";
import {
  ELECTION_REPOSITORY,
  MONITOR_STREAM_OPTIONS,
  type MonitorStreamOptions,
} from "./election-admin.tokens";
import { MonitorQuerySchema, type MonitorQueryDto } from "./dto/election-admin.dto";

@Controller("admin/monitor")
@UseGuards(AuthGuard, RolesGuard)
@Roles(Role.EC_ADMIN)
@UseFilters(GlobalExceptionFilter)
export class MonitorController {
  constructor(
    @Inject(GetMonitorSnapshot)
    private readonly getSnapshot: GetMonitorSnapshot,
    @Inject(ELECTION_REPOSITORY)
    private readonly repository: ElectionRepositoryPort,
    @Inject(MONITOR_STREAM_OPTIONS)
    private readonly streamOptions: MonitorStreamOptions,
  ) {}

  /** Current monitor snapshot (wrapped in the `{ data, meta }` envelope). */
  @Get("snapshot")
  @UseInterceptors(ResponseEnvelopeInterceptor)
  async snapshot(
    @Query(new ZodValidationPipe(MonitorQuerySchema)) query: MonitorQueryDto,
  ): Promise<MonitorSnapshot> {
    const electionId = await this.resolveElectionId(query.electionId);
    if (electionId === null) {
      throw new NotFoundError("ไม่พบการเลือกตั้งที่กำลังดำเนินอยู่");
    }
    const result = await this.getSnapshot.execute({ electionId });
    if (result.isErr()) {
      throw result.error;
    }
    return result.value;
  }

  /**
   * Server-Sent Events stream of the monitor snapshot. Emits an initial frame
   * immediately, then one every `intervalMs`, each as a `monitor` event whose
   * data is the {@link MonitorSnapshot}. Raw SSE — NOT wrapped by the envelope
   * interceptor (see the class doc).
   */
  @Sse("stream")
  stream(
    @Query(new ZodValidationPipe(MonitorQuerySchema)) query: MonitorQueryDto,
  ): Observable<MessageEvent> {
    return defer(() => from(this.resolveElectionId(query.electionId))).pipe(
      switchMap((electionId) => {
        if (electionId === null) {
          // No active election → complete with no frames.
          return from([] as MonitorSnapshot[]);
        }
        return interval(this.streamOptions.intervalMs).pipe(
          startWith(0),
          concatMap(() => from(this.getSnapshot.execute({ electionId }))),
          map((result) => (result.isOk() ? result.value : null)),
          filter((snapshot): snapshot is MonitorSnapshot => snapshot !== null),
        );
      }),
      map((snapshot): MessageEvent => ({ type: "monitor", data: snapshot })),
    );
  }

  /** Resolve an explicit electionId or fall back to the active election. */
  private async resolveElectionId(explicit: string | undefined): Promise<string | null> {
    if (explicit !== undefined && explicit.length > 0) {
      return explicit;
    }
    const active = await this.repository.findActiveElection();
    return active?.id ?? null;
  }
}
