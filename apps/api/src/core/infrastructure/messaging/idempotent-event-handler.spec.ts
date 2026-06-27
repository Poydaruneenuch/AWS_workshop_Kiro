/**
 * Unit tests (task 7.1/7.3) — idempotent consumer helper.
 *
 * The outbox dispatches at-least-once, so consumers must dedupe by `eventId`.
 * `makeIdempotentHandler` must invoke the wrapped handler exactly once per
 * distinct eventId, and must NOT record an id when the handler throws (so the
 * next at-least-once delivery retries it rather than dropping it).
 *
 * Runs in the `unit` Vitest project.
 */
import type { DomainEventEnvelope } from "@election/shared-types";
import { describe, expect, it, vi } from "vitest";

import {
  InMemoryProcessedEventRegistry,
  makeIdempotentHandler,
} from "./idempotent-event-handler";

function envelope(eventId: string): DomainEventEnvelope {
  return {
    eventId,
    eventName: "crypto.vote.submitted",
    version: 1,
    aggregateId: "agg",
    occurredAt: new Date().toISOString(),
    payload: { voteToken: eventId },
  };
}

describe("makeIdempotentHandler", () => {
  it("invokes the inner handler once per distinct eventId", async () => {
    const inner = vi.fn();
    const handler = makeIdempotentHandler(inner);

    await handler(envelope("e1"));
    await handler(envelope("e1")); // duplicate delivery
    await handler(envelope("e2"));

    expect(inner).toHaveBeenCalledTimes(2);
  });

  it("retries on the next delivery when the handler throws", async () => {
    const inner = vi
      .fn()
      .mockRejectedValueOnce(new Error("transient"))
      .mockResolvedValueOnce(undefined);
    const handler = makeIdempotentHandler(inner);

    await expect(handler(envelope("e1"))).rejects.toThrow("transient");
    // Not recorded as processed → redelivery actually re-runs the handler.
    await handler(envelope("e1"));

    expect(inner).toHaveBeenCalledTimes(2);
  });

  it("records distinct ids in the registry", async () => {
    const registry = new InMemoryProcessedEventRegistry();
    const handler = makeIdempotentHandler(vi.fn(), registry);

    await handler(envelope("e1"));
    await handler(envelope("e1"));
    await handler(envelope("e2"));

    expect(registry.size).toBe(2);
  });
});
