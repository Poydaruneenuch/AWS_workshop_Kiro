/**
 * Behaviour test — {@link ResultsPublishedConsumer} (US-022.3 / D3-3).
 *
 * Verifies the consumer invokes RefreshResultsProjection on
 * `counting.results.published`, is idempotent (dedupes same-eventId redelivery),
 * defers WITHOUT marking processed when the source is not published yet (so a
 * later redelivery can act), does not mark processed on a refresh error (retry
 * safe), and no-ops on a missing electionId. Framework-free fakes; runs in the
 * `unit` project (no IO).
 */
import {
  AppError,
  ErrorCode,
  ok,
  err,
  type Result,
} from "../../../../core/domain";
import type { Clock, DomainEventEnvelope } from "@election/shared-types";
import { beforeEach, describe, expect, it } from "vitest";

import {
  InMemoryProcessedEventRegistry,
  type ProcessedEventRegistry,
} from "../../../../core/infrastructure/messaging";
import type {
  RefreshOutcome,
  RefreshResultsProjectionRequest,
  RefreshResultsProjectionResult,
} from "../../application";
import {
  ResultsPublishedConsumer,
  RESULTS_PUBLISHED_EVENT,
  type RefreshResultsProjectionInvoker,
} from "./results-published-consumer";

const ELECTION = "election-1";

/** Fixed clock for deterministic `now`. */
class FixedClock implements Clock {
  constructor(private readonly value = new Date("2026-06-25T18:05:00.000Z")) {}
  now(): Date {
    return this.value;
  }
}

/** Recording fake of the RefreshResultsProjection use case. */
class FakeRefresh implements RefreshResultsProjectionInvoker {
  readonly calls: RefreshResultsProjectionRequest[] = [];

  constructor(
    private outcome: RefreshOutcome = "refreshed",
    private fail = false,
  ) {}

  setOutcome(outcome: RefreshOutcome): void {
    this.outcome = outcome;
  }

  setFail(fail: boolean): void {
    this.fail = fail;
  }

  async execute(
    request: RefreshResultsProjectionRequest,
  ): Promise<Result<RefreshResultsProjectionResult, AppError>> {
    this.calls.push(request);
    if (this.fail) {
      return err(new AppError(ErrorCode.DEPENDENCY_UNAVAILABLE, "source unavailable"));
    }
    return ok({
      electionId: request.electionId,
      outcome: this.outcome,
      view: this.outcome === "not-published" ? null : null,
    });
  }
}

/** Minimal EventBus that never delivers (the consumer is driven via handle()). */
const NOOP_EVENT_BUS = {
  publish: async (): Promise<void> => undefined,
  subscribe: () => ({ unsubscribe: (): void => undefined }),
};

function envelope(
  electionId: string | undefined,
  eventId = "evt-results-published-1",
): DomainEventEnvelope<{ electionId?: string; publishedAt?: string }> {
  return {
    eventId,
    eventName: RESULTS_PUBLISHED_EVENT,
    version: 1,
    aggregateId: electionId ?? "tally-1",
    occurredAt: "2026-06-25T18:00:00.000Z",
    payload: {
      ...(electionId === undefined ? {} : { electionId }),
      publishedAt: "2026-06-25T18:00:00.000Z",
    },
  };
}

function makeConsumer(
  refresh: FakeRefresh,
  processed: ProcessedEventRegistry = new InMemoryProcessedEventRegistry(),
): ResultsPublishedConsumer {
  return new ResultsPublishedConsumer({
    eventBus: NOOP_EVENT_BUS,
    refresh,
    clock: new FixedClock(),
    processed,
  });
}

describe("ResultsPublishedConsumer", () => {
  let refresh: FakeRefresh;
  let processed: InMemoryProcessedEventRegistry;
  let consumer: ResultsPublishedConsumer;

  beforeEach(() => {
    refresh = new FakeRefresh("refreshed");
    processed = new InMemoryProcessedEventRegistry();
    consumer = makeConsumer(refresh, processed);
  });

  it("refreshes the projection on counting.results.published", async () => {
    const handled = await consumer.handle(envelope(ELECTION));

    expect(handled).toBe(true);
    expect(refresh.calls).toEqual([
      { electionId: ELECTION, now: new Date("2026-06-25T18:05:00.000Z") },
    ]);
    expect(processed.size).toBe(1);
  });

  it("dedupes same-eventId redelivery (refreshes only once)", async () => {
    const event = envelope(ELECTION, "evt-dupe");

    const first = await consumer.handle(event);
    const second = await consumer.handle(event);

    expect(first).toBe(true);
    expect(second).toBe(false);
    expect(refresh.calls).toHaveLength(1);
  });

  it("marks a 'stale' outcome processed (definitive no-op)", async () => {
    refresh.setOutcome("stale");

    const handled = await consumer.handle(envelope(ELECTION));

    expect(handled).toBe(false);
    expect(processed.size).toBe(1);
  });

  it("defers when the source is not published yet (no-op, NOT marked processed)", async () => {
    refresh.setOutcome("not-published");
    const event = envelope(ELECTION, "evt-deferred");

    const handled = await consumer.handle(event);

    expect(handled).toBe(false);
    expect(processed.size).toBe(0);

    // A later redelivery, once the source is published, now refreshes.
    refresh.setOutcome("refreshed");
    expect(await consumer.handle(event)).toBe(true);
    expect(refresh.calls).toHaveLength(2);
  });

  it("does not mark processed when the refresh errors (retry safe)", async () => {
    refresh.setFail(true);
    const event = envelope(ELECTION, "evt-error");

    expect(await consumer.handle(event)).toBe(false);
    expect(processed.size).toBe(0);

    // Recovery: the same event redelivers and now succeeds.
    refresh.setFail(false);
    expect(await consumer.handle(event)).toBe(true);
  });

  it("no-ops on an event without an electionId", async () => {
    const handled = await consumer.handle(envelope(undefined, "evt-bad"));

    expect(handled).toBe(false);
    expect(refresh.calls).toHaveLength(0);
  });

  it("reads electionId from envelope metadata when the payload lacks it", async () => {
    const event = {
      ...envelope(undefined, "evt-meta"),
      metadata: { electionId: ELECTION },
    } as DomainEventEnvelope<{ electionId?: string; publishedAt?: string }>;

    const handled = await consumer.handle(event);

    expect(handled).toBe(true);
    expect(refresh.calls[0]!.electionId).toBe(ELECTION);
  });
});
