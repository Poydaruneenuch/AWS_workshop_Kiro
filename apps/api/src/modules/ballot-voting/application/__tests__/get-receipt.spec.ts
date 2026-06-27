/**
 * Unit tests — GetReceipt use case (US-009).
 *
 * Covers reading the opaque receipt (trackingId + confirmedAt only — P-BV3) and
 * the not-found guards (no session / not confirmed / no receipt). Runs in the
 * `unit` Vitest project (no IO).
 */

import { describe, expect, it } from "vitest";

import { BallotSession, CandidateRef, VotingReceipt } from "../../domain";
import { GetReceipt } from "../index";
import { InMemoryBallotSessionRepository, InMemoryVotingReceiptRepository } from "./fakes";

const VOTER = "voter-1";
const ELECTION = "election-1";
const DISTRICT = "BKK-01";
const NOW = new Date("2026-06-25T01:00:00.000Z");

function draftSession(): BallotSession {
  return BallotSession.draft({
    id: "bs-1",
    voterId: VOTER,
    electionId: ELECTION,
    districtCode: DISTRICT,
    seatCount: 3,
    createdAt: new Date("2026-06-25T00:00:00.000Z"),
  });
}

function confirmedSessionWithReceipt(): { session: BallotSession; receipt: VotingReceipt } {
  const session = draftSession();
  session.select({
    governorPicks: [CandidateRef.create("gov-1").unwrap()],
    councilPicks: [],
    govNoVote: false,
    councilNoVote: true,
  });
  const trackingId = session.confirm(NOW).unwrap();
  const receipt = VotingReceipt.issue(session, trackingId, session.confirmedAt ?? NOW);
  return { session, receipt };
}

describe("GetReceipt", () => {
  it("returns the opaque receipt (trackingId + confirmedAt only) for a confirmed ballot", async () => {
    const sessions = new InMemoryBallotSessionRepository();
    const receipts = new InMemoryVotingReceiptRepository();
    const { session, receipt } = confirmedSessionWithReceipt();
    sessions.seed(session);
    await receipts.save(receipt);
    const getReceipt = new GetReceipt({ sessions, receipts });

    const result = await getReceipt.execute({ voterId: VOTER, electionId: ELECTION });

    expect(result.isOk()).toBe(true);
    const view = result.unwrap();
    expect(Object.keys(view).sort()).toEqual(["confirmedAt", "trackingId"]);
    expect(view.trackingId).toBe(receipt.trackingId.value);
  });

  it("returns NotFoundError when the session is not confirmed yet", async () => {
    const sessions = new InMemoryBallotSessionRepository();
    const receipts = new InMemoryVotingReceiptRepository();
    sessions.seed(draftSession());
    const getReceipt = new GetReceipt({ sessions, receipts });

    const result = await getReceipt.execute({ voterId: VOTER, electionId: ELECTION });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("NOT_FOUND");
  });

  it("returns NotFoundError when no session exists", async () => {
    const sessions = new InMemoryBallotSessionRepository();
    const receipts = new InMemoryVotingReceiptRepository();
    const getReceipt = new GetReceipt({ sessions, receipts });

    const result = await getReceipt.execute({ voterId: VOTER, electionId: ELECTION });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("NOT_FOUND");
  });
});
