/**
 * Behaviour test — {@link InMemorySseResultsStreamPublisher} (US-022.3).
 *
 * Verifies the per-election fan-out the SSE endpoint relies on: a subscribed
 * listener receives a published snapshot; unsubscribe stops further delivery;
 * fan-out reaches every subscriber for the election and is isolated per election;
 * a throwing listener does not block the others. Framework-free; runs in the
 * `unit` project (no IO).
 */
import { describe, expect, it } from "vitest";

import type { PublicResultsView } from "../../domain";
import { InMemorySseResultsStreamPublisher } from "./in-memory-sse-results-stream.publisher";

const ELECTION = "election-1";

const viewOf = (electionId = ELECTION, lastUpdatedAt = "2026-06-25T18:05:00.000Z"): PublicResultsView => ({
  electionId,
  governor: { candidates: [{ candidateId: "G1", count: 5 }], noVote: 0, turnout: 5 },
  districts: [],
  verification: { merkleRoot: "root" },
  lastUpdatedAt,
});

describe("InMemorySseResultsStreamPublisher", () => {
  it("delivers a published snapshot to a subscribed listener", () => {
    const publisher = new InMemorySseResultsStreamPublisher();
    const received: PublicResultsView[] = [];
    publisher.subscribe(ELECTION, (view) => received.push(view));

    publisher.publish(ELECTION, viewOf());

    expect(received).toEqual([viewOf()]);
  });

  it("stops delivery after unsubscribe", () => {
    const publisher = new InMemorySseResultsStreamPublisher();
    const received: PublicResultsView[] = [];
    const sub = publisher.subscribe(ELECTION, (view) => received.push(view));

    publisher.publish(ELECTION, viewOf(ELECTION, "t1"));
    sub.unsubscribe();
    publisher.publish(ELECTION, viewOf(ELECTION, "t2"));

    expect(received).toHaveLength(1);
    expect(received[0]!.lastUpdatedAt).toBe("t1");
    expect(publisher.listenerCount(ELECTION)).toBe(0);
  });

  it("fans out to every subscriber for the election", () => {
    const publisher = new InMemorySseResultsStreamPublisher();
    const a: PublicResultsView[] = [];
    const b: PublicResultsView[] = [];
    publisher.subscribe(ELECTION, (v) => a.push(v));
    publisher.subscribe(ELECTION, (v) => b.push(v));

    publisher.publish(ELECTION, viewOf());

    expect(a).toHaveLength(1);
    expect(b).toHaveLength(1);
    expect(publisher.listenerCount(ELECTION)).toBe(2);
  });

  it("isolates fan-out per election (a subscriber only hears its own election)", () => {
    const publisher = new InMemorySseResultsStreamPublisher();
    const other: PublicResultsView[] = [];
    publisher.subscribe("election-other", (v) => other.push(v));

    publisher.publish(ELECTION, viewOf());

    expect(other).toHaveLength(0);
  });

  it("publish to an election with no subscribers is a no-op", () => {
    const publisher = new InMemorySseResultsStreamPublisher();
    expect(() => publisher.publish("nobody", viewOf("nobody"))).not.toThrow();
  });

  it("isolates a throwing listener so the others still receive the snapshot", () => {
    const publisher = new InMemorySseResultsStreamPublisher();
    const received: PublicResultsView[] = [];
    publisher.subscribe(ELECTION, () => {
      throw new Error("bad subscriber");
    });
    publisher.subscribe(ELECTION, (v) => received.push(v));

    expect(() => publisher.publish(ELECTION, viewOf())).not.toThrow();
    expect(received).toHaveLength(1);
  });

  it("unsubscribe is idempotent", () => {
    const publisher = new InMemorySseResultsStreamPublisher();
    const sub = publisher.subscribe(ELECTION, () => undefined);

    sub.unsubscribe();
    expect(() => sub.unsubscribe()).not.toThrow();
    expect(publisher.listenerCount(ELECTION)).toBe(0);
  });
});
