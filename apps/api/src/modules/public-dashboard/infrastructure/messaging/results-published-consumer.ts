/**
 * ResultsPublishedConsumer — idempotent consumer of counting-results'
 * `counting.results.published` domain event (US-022.3 / D3-3). Subscribes on the
 * foundation {@link EventBus} and, on each delivery, refreshes the public
 * dashboard projection for the election by invoking
 * {@link RefreshResultsProjection} (which pulls the source, projects it, persists
 * the durable read model, warms the cache, and broadcasts to SSE subscribers).
 *
 * Flow (re-delivery safe — events are at-least-once):
 *   1. read `electionId` from the event payload (fallback: envelope metadata); a
 *      missing id is a safe no-op (logged);
 *   2. IDEMPOTENT: a {@link ProcessedEventRegistry} dedupes by `eventId` — a
 *      second delivery of the same event is a no-op (defence in depth on top of
 *      the use case's own monotonicity guard, P-PD3);
 *   3. invoke {@link RefreshResultsProjection.execute} with the clock's `now`;
 *   4. on a `"refreshed"` / `"stale"` outcome the event is marked processed (a
 *      definitive result). On `"not-published"` the event is NOT marked
 *      processed — the source is not ready yet, so a later redelivery can still
 *      act (fail-open on retry, mirrors PollClosedConsumer's deferral).
 *
 * Lifecycle via onModuleInit / onModuleDestroy (start / stop). Handler errors are
 * logged and swallowed so one bad event never blocks the bus — and the event is
 * NOT marked processed, so it can be retried. Framework / IO is allowed here
 * (infrastructure); the domain / application layers stay pure. NO PII is logged
 * (only eventId / electionId / outcome).
 */
import type {
  AppError,
  Result,
} from "../../../../core/domain";
import type {
  Clock,
  DomainEventEnvelope,
  EventBus,
  Subscription,
} from "@election/shared-types";

import {
  InMemoryProcessedEventRegistry,
  type ProcessedEventRegistry,
} from "../../../../core/infrastructure/messaging";
import type {
  RefreshResultsProjectionRequest,
  RefreshResultsProjectionResult,
} from "../../application";

/** Canonical event name for counting-results publishing an election's results. */
export const RESULTS_PUBLISHED_EVENT = "counting.results.published";

/** Minimal structured-logging surface (foundation Pino logger satisfies it). */
export interface ResultsPublishedConsumerLogger {
  info(message: string, context?: Record<string, unknown>): void;
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}

/** Defensive view of the `counting.results.published` payload. */
interface ResultsPublishedPayload {
  readonly electionId?: string;
  readonly publishedAt?: string;
}

/**
 * Minimal invoker the consumer drives — public-dashboard's
 * {@link RefreshResultsProjection} use case satisfies it exactly. Kept as an
 * interface so the consumer never imports the concrete use-case class (Clean
 * Architecture) and stays unit-testable with a fake.
 */
export interface RefreshResultsProjectionInvoker {
  execute(
    request: RefreshResultsProjectionRequest,
  ): Promise<Result<RefreshResultsProjectionResult, AppError>>;
}

/** Construction dependencies for {@link ResultsPublishedConsumer}. */
export interface ResultsPublishedConsumerDeps {
  /** Foundation in-process EventBus. */
  readonly eventBus: EventBus;
  /** Refresh-projection use case (pulls source → persist → cache → broadcast). */
  readonly refresh: RefreshResultsProjectionInvoker;
  /** Clock supplying the refresh `now`. */
  readonly clock: Clock;
  /** Dedupe store keyed by eventId (defaults to in-memory, per-process). */
  readonly processed?: ProcessedEventRegistry;
  /** Optional structured logger. */
  readonly logger?: ResultsPublishedConsumerLogger;
}

export class ResultsPublishedConsumer {
  private readonly eventBus: EventBus;
  private readonly refresh: RefreshResultsProjectionInvoker;
  private readonly clock: Clock;
  private readonly processed: ProcessedEventRegistry;
  private readonly logger?: ResultsPublishedConsumerLogger;

  private subscription: Subscription | undefined;

  constructor(deps: ResultsPublishedConsumerDeps) {
    this.eventBus = deps.eventBus;
    this.refresh = deps.refresh;
    this.clock = deps.clock;
    this.processed = deps.processed ?? new InMemoryProcessedEventRegistry();
    this.logger = deps.logger;
  }

  /**
   * Subscribes to `counting.results.published`. Idempotent — a second call
   * without {@link stop} is ignored.
   */
  start(): void {
    if (this.subscription !== undefined) {
      return;
    }
    this.subscription = this.eventBus.subscribe<ResultsPublishedPayload>(
      RESULTS_PUBLISHED_EVENT,
      async (event) => {
        await this.handle(event);
      },
    );
  }

  /** Unsubscribes. Safe to call multiple times. */
  stop(): void {
    this.subscription?.unsubscribe();
    this.subscription = undefined;
  }

  /** Nest lifecycle hook — begin consuming when the module boots. */
  onModuleInit(): void {
    this.start();
  }

  /** Nest lifecycle hook — stop consuming on shutdown. */
  onModuleDestroy(): void {
    this.stop();
  }

  /**
   * Handles one delivery. Exposed for tests; the bus calls it internally.
   * Returns `true` only when this delivery refreshed the projection.
   */
  async handle(event: DomainEventEnvelope<ResultsPublishedPayload>): Promise<boolean> {
    const electionId = this.readElectionId(event);
    if (!electionId) {
      this.logger?.warn("results-published: event without electionId; skipping", {
        eventId: event.eventId,
      });
      return false;
    }

    try {
      // Idempotent: this delivery has already been handled (at-least-once) — no-op.
      if (await this.processed.has(event.eventId)) {
        return false;
      }

      const result = await this.refresh.execute({
        electionId,
        now: this.clock.now(),
      });

      if (result.isErr()) {
        // Do NOT mark processed — a transient failure can be retried on redelivery.
        this.logger?.error("results-published: refresh failed", {
          eventId: event.eventId,
          electionId,
          error: result.unwrapErr().message,
        });
        return false;
      }

      const { outcome } = result.unwrap();

      if (outcome === "not-published") {
        // Source not ready yet — defer WITHOUT marking processed so a later
        // redelivery (after the source is published) can still refresh.
        this.logger?.info("results-published: source not published yet; deferring (no-op)", {
          eventId: event.eventId,
          electionId,
        });
        return false;
      }

      // "refreshed" / "stale" are definitive — mark processed (redelivery no-op).
      await this.processed.add(event.eventId);
      this.logger?.info("results-published: projection refresh handled", {
        eventId: event.eventId,
        electionId,
        outcome,
      });
      return outcome === "refreshed";
    } catch (cause) {
      this.logger?.error("results-published: handler error", {
        eventId: event.eventId,
        error: cause instanceof Error ? cause.message : String(cause),
      });
      return false;
    }
  }

  /** Reads `electionId` from the payload, falling back to envelope metadata. */
  private readElectionId(
    event: DomainEventEnvelope<ResultsPublishedPayload>,
  ): string | undefined {
    const fromPayload = (event.payload as Record<string, unknown> | undefined)?.electionId;
    if (typeof fromPayload === "string" && fromPayload.length > 0) {
      return fromPayload;
    }
    const fromMeta = event.metadata?.electionId;
    return typeof fromMeta === "string" && fromMeta.length > 0 ? fromMeta : undefined;
  }
}
