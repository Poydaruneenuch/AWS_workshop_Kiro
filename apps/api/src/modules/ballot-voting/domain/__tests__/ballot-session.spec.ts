import { describe, it, expect } from "vitest";

import { BallotSession } from "../ballot-session";
import { BallotSessionStatus } from "../ballot-session-status";
import { type BallotSelection } from "../ballot-selection-rules";
import { BallotConfirmedEvent } from "../events/ballot-confirmed.event";
import { ReceiptIssuedEvent } from "../events/receipt-issued.event";
import { CandidateRef } from "../value-objects/candidate-ref";
import { VotingReceipt } from "../voting-receipt";

const cand = (n: number): CandidateRef => CandidateRef.create(`candidate-${n}`).unwrap();

function draft(seatCount = 3): BallotSession {
  return BallotSession.draft({
    id: "bs-1",
    voterId: "voter-1",
    electionId: "election-1",
    districtCode: "BKK-01",
    seatCount,
    createdAt: new Date("2026-06-25T00:00:00.000Z"),
  });
}

const validSelection: BallotSelection = {
  governorPicks: [cand(1)],
  councilPicks: [cand(2), cand(3)],
  govNoVote: false,
  councilNoVote: false,
};

describe("BallotSession — draft", () => {
  it("starts DRAFT with no picks and no receipt", () => {
    const s = draft();
    expect(s.status).toBe(BallotSessionStatus.DRAFT);
    expect(s.isDraft()).toBe(true);
    expect(s.isConfirmed()).toBe(false);
    expect(s.allCandidateIds()).toEqual([]);
    expect(s.receiptRef).toBeNull();
    expect(s.confirmedAt).toBeNull();
  });
});

describe("BallotSession — select", () => {
  it("stores a valid selection", () => {
    const s = draft();
    const r = s.select(validSelection);
    expect(r.isOk()).toBe(true);
    expect(s.allCandidateIds()).toEqual(["candidate-1", "candidate-2", "candidate-3"]);
  });

  it("rejects an invalid selection (too many GOVERNOR picks) without mutating", () => {
    const s = draft();
    const r = s.select({ ...validSelection, governorPicks: [cand(1), cand(2)] });
    expect(r.isErr()).toBe(true);
    expect(s.allCandidateIds()).toEqual([]);
  });
});

describe("BallotSession — confirm", () => {
  it("transitions DRAFT → CONFIRMED, sets receipt + confirmedAt", () => {
    const s = draft();
    s.select(validSelection);
    const now = new Date("2026-06-25T09:00:00.000Z");
    const r = s.confirm(now);
    expect(r.isOk()).toBe(true);
    expect(s.status).toBe(BallotSessionStatus.CONFIRMED);
    expect(s.receiptRef).not.toBeNull();
    expect(s.confirmedAt?.toISOString()).toBe(now.toISOString());
    expect(r.unwrap()).toBe(s.receiptRef);
  });

  it("records voting.ballot.confirmed and voting.receipt.issued (no choices in payload)", () => {
    const s = draft();
    s.select(validSelection);
    s.confirm(new Date("2026-06-25T09:00:00.000Z"));

    const events = s.domainEvents;
    const confirmed = events.find((e): e is BallotConfirmedEvent => e instanceof BallotConfirmedEvent);
    const issued = events.find((e): e is ReceiptIssuedEvent => e instanceof ReceiptIssuedEvent);
    expect(confirmed).toBeDefined();
    expect(issued).toBeDefined();

    const confirmedPayload = JSON.stringify(confirmed?.payload);
    const issuedPayload = JSON.stringify(issued?.payload);
    for (const id of s.allCandidateIds()) {
      expect(confirmedPayload).not.toContain(id);
      expect(issuedPayload).not.toContain(id);
    }
    expect(Object.keys(confirmed?.payload ?? {}).sort()).toEqual(["ballotSessionId", "districtCode", "occurredAt"]);
    expect(Object.keys(issued?.payload ?? {}).sort()).toEqual(["ballotSessionId", "occurredAt", "trackingId"]);
  });

  it("is idempotent: re-confirm returns the same receipt and adds no new events", () => {
    const s = draft();
    s.confirm(new Date("2026-06-25T09:00:00.000Z"));
    const receipt = s.receiptRef;
    const eventCount = s.domainEvents.length;

    const again = s.confirm(new Date("2026-06-25T10:00:00.000Z"));
    expect(again.isOk()).toBe(true);
    expect(again.unwrap()).toBe(receipt);
    expect(s.receiptRef).toBe(receipt);
    expect(s.domainEvents.length).toBe(eventCount);
  });

  it("confirms a fresh draft (abstain-equivalent empty ballot)", () => {
    const s = draft(1);
    const r = s.confirm(new Date("2026-06-25T09:00:00.000Z"));
    expect(r.isOk()).toBe(true);
    expect(s.status).toBe(BallotSessionStatus.CONFIRMED);
  });

  it("rejects select after confirm", () => {
    const s = draft();
    s.confirm(new Date("2026-06-25T09:00:00.000Z"));
    expect(s.select(validSelection).isErr()).toBe(true);
  });
});

describe("VotingReceipt", () => {
  it("issue exposes only trackingId + confirmedAt (no ballot content)", () => {
    const s = draft();
    s.select(validSelection);
    const confirmedAt = new Date("2026-06-25T09:00:00.000Z");
    s.confirm(confirmedAt);
    const trackingId = s.receiptRef;
    if (trackingId === null) {
      throw new Error("expected a receipt tracking id");
    }

    const receipt = VotingReceipt.issue(s, trackingId, confirmedAt);
    expect(receipt.ballotSessionId).toBe("bs-1");
    expect(receipt.trackingId).toBe(trackingId);
    expect(receipt.toView()).toEqual({
      trackingId: trackingId.value,
      confirmedAt: confirmedAt.toISOString(),
    });
    const serialized = JSON.stringify(receipt.toView());
    expect(serialized).not.toContain("candidate-1");
    expect(serialized).not.toContain("bs-1"); // session id not leaked in the view
  });
});
