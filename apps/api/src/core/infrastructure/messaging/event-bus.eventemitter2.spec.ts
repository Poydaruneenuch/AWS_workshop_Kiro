/**
 * Unit tests (task 7.2) — EventEmitter2EventBus.
 *
 * Verifies the EventBus port behaviour: publish/subscribe delivery, the
 * `[domain].[entity].[action]` naming convention enforced on publish, wildcard
 * subscriptions, and unsubscribe.
 *
 * Runs in the `unit` Vitest project. Requires `eventemitter2` (declared in
 * apps/api/package.json).
 */
import type { DomainEventEnvelope } from "@election/shared-types";
import { describe, expect, it, vi } from "vitest";

import { EventEmitter2EventBus } from "./event-bus.eventemitter2";

function envelope<TPayload>(
  eventName: string,
  payload: TPayload,
  eventId = "11111111-1111-4111-8111-111111111111",
): DomainEventEnvelope<TPayload> {
  return {
    eventId,
    eventName,
    version: 1,
    aggregateId: "agg-1",
    occurredAt: new Date().toISOString(),
    payload,
  };
}

describe("EventEmitter2EventBus", () => {
  it("delivers a published event to a matching subscriber", async () => {
    const bus = new EventEmitter2EventBus();
    const handler = vi.fn();
    bus.subscribe("voting.ballot.confirmed", handler);

    const env = envelope("voting.ballot.confirmed", { ballotSessionId: "s1" });
    await bus.publish(env);

    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler).toHaveBeenCalledWith(env);
  });

  it("awaits async handlers before publish resolves", async () => {
    const bus = new EventEmitter2EventBus();
    const order: string[] = [];
    bus.subscribe("admin.poll.closed", async () => {
      await new Promise((r) => setTimeout(r, 5));
      order.push("handler");
    });

    await bus.publish(envelope("admin.poll.closed", { electionId: "e1" }));
    order.push("after-publish");

    expect(order).toEqual(["handler", "after-publish"]);
  });

  it("supports wildcard subscriptions", async () => {
    const bus = new EventEmitter2EventBus();
    const handler = vi.fn();
    bus.subscribe("voting.ballot.*", handler);

    await bus.publish(envelope("voting.ballot.confirmed", {}));
    await bus.publish(envelope("voting.ballot.cancelled", {}));

    expect(handler).toHaveBeenCalledTimes(2);
  });

  it("does not deliver to non-matching subscribers", async () => {
    const bus = new EventEmitter2EventBus();
    const handler = vi.fn();
    bus.subscribe("counting.results.published", handler);

    await bus.publish(envelope("voting.ballot.confirmed", {}));

    expect(handler).not.toHaveBeenCalled();
  });

  it("stops delivering after unsubscribe", async () => {
    const bus = new EventEmitter2EventBus();
    const handler = vi.fn();
    const sub = bus.subscribe("admin.poll.closed", handler);

    await bus.publish(envelope("admin.poll.closed", {}));
    sub.unsubscribe();
    await bus.publish(envelope("admin.poll.closed", {}));

    expect(handler).toHaveBeenCalledTimes(1);
  });

  it("rejects publishing an event whose name breaks the convention", async () => {
    const bus = new EventEmitter2EventBus();
    await expect(
      bus.publish(envelope("not-a-valid-name", {})),
    ).rejects.toThrow(/Invalid event name/);
    await expect(
      bus.publish(envelope("voting.ballot", {})),
    ).rejects.toThrow(/Invalid event name/);
  });
});
