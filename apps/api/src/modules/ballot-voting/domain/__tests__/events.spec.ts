import { describe, it, expect } from "vitest";

import { isValidEventName } from "../../../../core/domain";
import { BallotConfirmedEvent } from "../events/ballot-confirmed.event";
import { ReceiptIssuedEvent } from "../events/receipt-issued.event";

/**
 * Guards that the domain event names conform to the foundation
 * DOMAIN_EVENT_NAME_PATTERN (`[domain].[entity].[action]`, lower-kebab). The
 * EventBus rejects any non-conforming name at publish time — the sibling units
 * verify their names the same way.
 */
describe("ballot-voting domain event names", () => {
  it("voting.ballot.confirmed is a valid event name", () => {
    expect(BallotConfirmedEvent.NAME).toBe("voting.ballot.confirmed");
    expect(isValidEventName(BallotConfirmedEvent.NAME)).toBe(true);
  });

  it("voting.receipt.issued is a valid event name", () => {
    expect(ReceiptIssuedEvent.NAME).toBe("voting.receipt.issued");
    expect(isValidEventName(ReceiptIssuedEvent.NAME)).toBe(true);
  });

  it("ballot.confirmed payload carries no ballot content (only id/district/time)", () => {
    const e = new BallotConfirmedEvent("bs-1", "BKK-01", new Date("2026-06-25T09:00:00.000Z"));
    expect(e.payload).toEqual({
      ballotSessionId: "bs-1",
      districtCode: "BKK-01",
      occurredAt: "2026-06-25T09:00:00.000Z",
    });
    expect(e.aggregateId).toBe("bs-1");
  });

  it("receipt.issued payload carries only the opaque tracking id (no choices)", () => {
    const e = new ReceiptIssuedEvent("bs-1", "track-abc", new Date("2026-06-25T09:00:00.000Z"));
    expect(e.payload).toEqual({
      ballotSessionId: "bs-1",
      trackingId: "track-abc",
      occurredAt: "2026-06-25T09:00:00.000Z",
    });
    expect(e.aggregateId).toBe("bs-1");
  });
});
