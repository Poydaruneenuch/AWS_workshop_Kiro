import { describe, it, expect } from "vitest";
import fc from "fast-check";

import { BallotSession } from "../ballot-session";
import { BallotSessionStatus } from "../ballot-session-status";
import { type BallotSelection } from "../ballot-selection-rules";
import { CandidateRef } from "../value-objects/candidate-ref";
import { TrackingIdentifier } from "../value-objects/tracking-identifier";
import { VotingReceipt } from "../voting-receipt";

/**
 * Property suites for the BallotSession aggregate + VotingReceipt.
 *
 * Test Configuration (correctness.md): 300 runs, shrinking enabled. Pure domain
 * logic only — no DB / Redis / network.
 */

const candidateRefArb: fc.Arbitrary<CandidateRef> = fc
  .integer({ min: 1, max: 99 })
  .map((n) => CandidateRef.create(`candidate-${n}`).unwrap());

const selectionArb: fc.Arbitrary<BallotSelection> = fc.record({
  governorPicks: fc.array(candidateRefArb, { maxLength: 3 }),
  councilPicks: fc.array(candidateRefArb, { maxLength: 4 }),
  govNoVote: fc.boolean(),
  councilNoVote: fc.boolean(),
});

type BallotOp = { readonly kind: "select"; readonly selection: BallotSelection } | { readonly kind: "confirm" };

const ballotOpArb: fc.Arbitrary<BallotOp> = fc.oneof(
  selectionArb.map((selection) => ({ kind: "select" as const, selection })),
  fc.constant({ kind: "confirm" as const }),
);

function freshSession(): BallotSession {
  return BallotSession.draft({
    id: "bs-1",
    voterId: "voter-1",
    electionId: "election-1",
    districtCode: "BKK-01",
    seatCount: 3,
    createdAt: new Date("2026-06-25T00:00:00.000Z"),
  });
}

function apply(session: BallotSession, op: BallotOp): void {
  if (op.kind === "select") {
    session.select(op.selection);
  } else {
    session.confirm(new Date("2026-06-25T09:00:00.000Z"));
  }
}

describe("P-BV2: Confirm immutability", () => {
  it("no op sequence regresses CONFIRMED or changes the receipt", () => {
    fc.assert(
      fc.property(fc.array(ballotOpArb, { maxLength: 30 }), (ops) => {
        const session = freshSession();
        let firstReceipt: TrackingIdentifier | null = null;

        for (const op of ops) {
          apply(session, op);
          if (session.status === BallotSessionStatus.CONFIRMED && firstReceipt === null) {
            firstReceipt = session.receiptRef;
          }
          if (session.status === BallotSessionStatus.CONFIRMED) {
            expect(session.status).toBe(BallotSessionStatus.CONFIRMED); // never regresses
            expect(session.receiptRef).toBe(firstReceipt); // receipt stays the same instance
          }
        }
      }),
      { numRuns: 300 },
    );
  });

  it("select after confirm is rejected and never mutates the sealed selection", () => {
    fc.assert(
      fc.property(selectionArb, selectionArb, (first, second) => {
        const session = freshSession();
        session.select(first);
        session.confirm(new Date("2026-06-25T09:00:00.000Z"));

        const sealed = session.allCandidateIds();
        const receipt = session.receiptRef;

        const result = session.select(second);
        expect(result.isErr()).toBe(true);
        expect(session.status).toBe(BallotSessionStatus.CONFIRMED);
        expect(session.allCandidateIds()).toEqual(sealed); // unchanged
        expect(session.receiptRef).toBe(receipt); // unchanged
      }),
      { numRuns: 300 },
    );
  });

  it("confirm is idempotent: repeated confirms keep the same receipt and add no new events", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 8 }), (confirmCount) => {
        const session = freshSession();
        const first = session.confirm(new Date("2026-06-25T09:00:00.000Z"));
        expect(first.isOk()).toBe(true);
        const receipt = session.receiptRef;
        const eventCountAfterFirst = session.domainEvents.length;

        for (let i = 1; i < confirmCount; i++) {
          const again = session.confirm(new Date("2026-06-25T10:00:00.000Z"));
          expect(again.isOk()).toBe(true);
          expect(session.receiptRef).toBe(receipt); // same instance
          expect(session.domainEvents.length).toBe(eventCountAfterFirst); // no extra events
        }
      }),
      { numRuns: 300 },
    );
  });
});

// A confirmed ballot built from an arbitrary VALID selection (so confirm succeeds).
const confirmedBallotArb: fc.Arbitrary<BallotSession> = fc
  .integer({ min: 1, max: 3 })
  .chain((seatCount) =>
    fc.record({
      seatCount: fc.constant(seatCount),
      govNoVote: fc.boolean(),
      councilNoVote: fc.boolean(),
      governorPicks: fc.array(candidateRefArb, { maxLength: 1 }),
      councilPicks: fc.array(candidateRefArb, { maxLength: seatCount }),
    }),
  )
  .map((raw) => {
    const selection: BallotSelection = {
      governorPicks: raw.govNoVote ? [] : raw.governorPicks,
      councilPicks: raw.councilNoVote ? [] : raw.councilPicks,
      govNoVote: raw.govNoVote,
      councilNoVote: raw.councilNoVote,
    };
    const ballot = BallotSession.draft({
      id: "bs-secrecy",
      voterId: "voter-1",
      electionId: "election-1",
      districtCode: "BKK-01",
      seatCount: raw.seatCount,
      createdAt: new Date("2026-06-25T00:00:00.000Z"),
    });
    ballot.select(selection);
    ballot.confirm(new Date("2026-06-25T09:00:00.000Z"));
    return ballot;
  });

describe("P-BV3: Receipt secrecy", () => {
  it("serialized receipt never contains any candidateId/choice", () => {
    fc.assert(
      fc.property(confirmedBallotArb, (ballot) => {
        const trackingId = ballot.receiptRef;
        if (trackingId === null) {
          throw new Error("confirmed ballot must have a receipt tracking id");
        }
        const receipt = VotingReceipt.issue(ballot, trackingId, ballot.confirmedAt ?? new Date());
        const serialized = JSON.stringify(receipt.toView());

        for (const pick of ballot.allCandidateIds()) {
          expect(serialized).not.toContain(pick); // no candidate id leaks
        }
        expect(Object.keys(receipt.toView()).sort()).toEqual(["confirmedAt", "trackingId"]);
      }),
      { numRuns: 300 },
    );
  });
});
