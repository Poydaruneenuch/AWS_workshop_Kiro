/**
 * Behaviour test — {@link PollClosedConsumer} (US-013.1 / D3-4).
 *
 * Verifies the consumer transitions an election's TallySession to READY on
 * `admin.poll.closed` when a threshold key exists; fails closed (no-op, NOT
 * marked processed) when no key exists yet so a later redelivery can act; is
 * idempotent when a session already exists; dedupes same-eventId redelivery; and
 * no-ops on a missing electionId. Framework-free fakes; runs in the `unit`
 * project (no IO).
 */
import type { DomainEventEnvelope } from "@election/shared-types";
import { beforeEach, describe, expect, it } from "vitest";

import { TallySessionState } from "../../domain";
import {
  ELECTION,
  FakeClock,
  InMemoryTallyResultRepository,
  RecordingEventBus,
  buildThresholdKey,
  readySession,
} from "../../application/__tests__/fakes";
import type {
  ElectionKeyLifecyclePort,
  ThresholdKeyView,
} from "../../application/ports";
import { PollClosedConsumer, POLL_CLOSED_EVENT } from "./poll-closed-consumer";

/** Local mutable {@link ElectionKeyLifecyclePort} (the shared fake is immutable). */
class MutableKeyLifecycle implements ElectionKeyLifecyclePort {
  constructor(private key: ThresholdKeyView | null) {}

  setKey(key: ThresholdKeyView | null): void {
    this.key = key;
  }

  async getThresholdKey(_electionId: string): Promise<ThresholdKeyView | null> {
    return this.key;
  }
}

interface PollClosedPayload {
  readonly electionId: string;
  readonly closeAt: string;
}

function envelope(
  electionId: string,
  eventId = "evt-poll-closed-1",
): DomainEventEnvelope<PollClosedPayload> {
  return {
    eventId,
    eventName: POLL_CLOSED_EVENT,
    version: 1,
    aggregateId: "schedule-1",
    occurredAt: "2026-06-25T17:00:00.000Z",
    payload: { electionId, closeAt: "2026-06-25T17:00:00.000Z" },
  };
}

function makeConsumer(keyAvailable: boolean): {
  consumer: PollClosedConsumer;
  repository: InMemoryTallyResultRepository;
  keyLifecycle: MutableKeyLifecycle;
} {
  const repository = new InMemoryTallyResultRepository();
  const keyLifecycle = new MutableKeyLifecycle(
    keyAvailable ? buildThresholdKey(2, 3).view : null,
  );
  const consumer = new PollClosedConsumer({
    eventBus: new RecordingEventBus(),
    keyLifecycle,
    repository,
    clock: new FakeClock(),
  });
  return { consumer, repository, keyLifecycle };
}

describe("PollClosedConsumer", () => {
  let h: ReturnType<typeof makeConsumer>;

  beforeEach(() => {
    h = makeConsumer(true);
  });

  it("creates a READY tally session on poll close when a threshold key exists", async () => {
    const handled = await h.consumer.handle(envelope(ELECTION));

    expect(handled).toBe(true);
    expect(h.repository.sessionSaves).toBe(1);
    const session = await h.repository.loadSession(ELECTION);
    expect(session?.electionId).toBe(ELECTION);
    expect(session?.state).toBe(TallySessionState.READY);
    expect(session?.threshold.k).toBe(2);
    expect(session?.threshold.n).toBe(3);
  });

  it("is idempotent: no-op when a session already exists for the election", async () => {
    h.repository.setSession(readySession(2, 3));

    const handled = await h.consumer.handle(envelope(ELECTION));

    expect(handled).toBe(false);
    expect(h.repository.sessionSaves).toBe(0);
  });

  it("dedupes same-eventId redelivery (creates the session only once)", async () => {
    const event = envelope(ELECTION, "evt-dupe");

    const first = await h.consumer.handle(event);
    const second = await h.consumer.handle(event);

    expect(first).toBe(true);
    expect(second).toBe(false);
    expect(h.repository.sessionSaves).toBe(1);
  });

  it("fails closed when no threshold key exists yet (no-op, deferred)", async () => {
    const noKey = makeConsumer(false);

    const handled = await noKey.consumer.handle(envelope(ELECTION));

    expect(handled).toBe(false);
    expect(noKey.repository.sessionSaves).toBe(0);
    expect(await noKey.repository.loadSession(ELECTION)).toBeNull();
  });

  it("acts on a later redelivery once the threshold key becomes available", async () => {
    const deferred = makeConsumer(false);
    const event = envelope(ELECTION, "evt-deferred");

    // First delivery before the key exists — no-op, NOT marked processed.
    expect(await deferred.consumer.handle(event)).toBe(false);

    // Key is generated; the SAME event redelivers and now creates the session.
    deferred.keyLifecycle.setKey(buildThresholdKey(2, 3).view);
    expect(await deferred.consumer.handle(event)).toBe(true);
    expect(deferred.repository.sessionSaves).toBe(1);
  });

  it("no-ops on an event without an electionId", async () => {
    const malformed = {
      eventId: "evt-bad",
      eventName: POLL_CLOSED_EVENT,
      version: 1,
      aggregateId: "schedule-1",
      occurredAt: "2026-06-25T17:00:00.000Z",
      payload: { closeAt: "2026-06-25T17:00:00.000Z" },
    } as unknown as DomainEventEnvelope<PollClosedPayload>;

    const handled = await h.consumer.handle(malformed);

    expect(handled).toBe(false);
    expect(h.repository.sessionSaves).toBe(0);
  });
});
