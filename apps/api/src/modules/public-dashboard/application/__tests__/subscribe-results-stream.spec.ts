/**
 * Unit tests — SubscribeResultsStream use case (US-022.1 / US-022.3).
 *
 * Covers: returns the current snapshot (cache → durable) on subscribe, receives
 * subsequent published updates via the listener, returns a `null` snapshot when
 * not published yet (open empty stream), and the unsubscribe handle stops
 * further deliveries. Runs in the `unit` Vitest project.
 */
import { describe, expect, it } from "vitest";

import { PublicResultsProjector, type PublicResultsView } from "../../domain";
import { SubscribeResultsStream } from "../use-cases/subscribe-results-stream";
import {
  buildSource,
  ELECTION,
  InMemoryProjectionCache,
  InMemoryProjectionRepository,
  InMemoryStreamPublisher,
} from "./fakes";

const LAST_UPDATED = "2026-06-25T19:30:00.000Z";

function view(updatedAt = LAST_UPDATED): PublicResultsView {
  return PublicResultsProjector.project(buildSource(), { lastUpdatedAt: updatedAt });
}

function deps() {
  return {
    cache: new InMemoryProjectionCache(),
    repository: new InMemoryProjectionRepository(),
    publisher: new InMemoryStreamPublisher(),
  };
}

describe("SubscribeResultsStream", () => {
  it("returns the current snapshot from cache and a live subscription", async () => {
    const d = deps();
    await d.cache.set(ELECTION, view());

    const received: PublicResultsView[] = [];
    const result = await new SubscribeResultsStream(d).execute({
      electionId: ELECTION,
      listener: (v) => received.push(v),
    });

    expect(result.snapshot).toEqual(view());
    expect(d.publisher.listenerCount(ELECTION)).toBe(1);

    // A subsequent refresh is delivered to the listener.
    const next = view("2026-06-25T20:00:00.000Z");
    d.publisher.publish(ELECTION, next);
    expect(received).toEqual([next]);
  });

  it("falls back to the durable store for the initial snapshot on a cache miss", async () => {
    const d = deps();
    d.repository.seed(view());

    const result = await new SubscribeResultsStream(d).execute({
      electionId: ELECTION,
      listener: () => undefined,
    });

    expect(result.snapshot).toEqual(view());
  });

  it("returns a null snapshot when not published yet (open empty stream)", async () => {
    const d = deps();

    const result = await new SubscribeResultsStream(d).execute({
      electionId: ELECTION,
      listener: () => undefined,
    });

    expect(result.snapshot).toBeNull();
    // Still subscribed — the stream stays open until the first refresh.
    expect(d.publisher.listenerCount(ELECTION)).toBe(1);
  });

  it("unsubscribe stops further deliveries", async () => {
    const d = deps();
    const received: PublicResultsView[] = [];
    const result = await new SubscribeResultsStream(d).execute({
      electionId: ELECTION,
      listener: (v) => received.push(v),
    });

    result.subscription.unsubscribe();
    d.publisher.publish(ELECTION, view());

    expect(received).toHaveLength(0);
    expect(d.publisher.listenerCount(ELECTION)).toBe(0);
  });
});
