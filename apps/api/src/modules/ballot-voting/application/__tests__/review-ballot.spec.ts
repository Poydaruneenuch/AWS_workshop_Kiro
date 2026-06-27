/**
 * Unit tests — ReviewBallot use case (US-008).
 *
 * Covers the draft → summary projection (picks enriched with number/name, and
 * the "NO_VOTE" abstain marker) and the no-draft / no-session guards. Runs in
 * the `unit` Vitest project (no IO).
 */

import { describe, expect, it } from "vitest";

import { BallotKind, BallotSession } from "../../domain";
import { NO_VOTE, ReviewBallot } from "../index";
import {
  FakeElectionConfigQuery,
  InMemoryBallotDraftStore,
  InMemoryBallotSessionRepository,
  councilCandidate,
  governorCandidate,
} from "./fakes";

const VOTER = "voter-1";
const ELECTION = "election-1";
const DISTRICT = "BKK-01";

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

function makeHarness(seedSession: BallotSession | null = draftSession()) {
  const sessions = new InMemoryBallotSessionRepository();
  if (seedSession !== null) {
    sessions.seed(seedSession);
  }
  const drafts = new InMemoryBallotDraftStore();
  const electionConfig = new FakeElectionConfigQuery();
  electionConfig.setCandidates([
    governorCandidate("gov-1", 7),
    councilCandidate("cou-1", 3, DISTRICT),
  ]);
  const reviewBallot = new ReviewBallot({ sessions, drafts, electionConfig });
  return { reviewBallot, sessions, drafts, electionConfig };
}

describe("ReviewBallot", () => {
  it("summarizes draft picks enriched with number/name, and abstain as NO_VOTE", async () => {
    const h = makeHarness();
    await h.drafts.save({
      ballotSessionId: "bs-1",
      choices: [
        { kind: BallotKind.GOVERNOR, candidateIds: ["gov-1"], noVote: false },
        { kind: BallotKind.COUNCIL, candidateIds: [], noVote: true },
      ],
      savedAt: "2026-06-25T01:00:00.000Z",
    });

    const result = await h.reviewBallot.execute({ voterId: VOTER, electionId: ELECTION });

    expect(result.isOk()).toBe(true);
    const data = result.unwrap();
    expect(data.step.current).toBe(3);

    const governor = data.summary.find((s) => s.kind === BallotKind.GOVERNOR)!;
    const council = data.summary.find((s) => s.kind === BallotKind.COUNCIL)!;

    expect(governor.chosen).toEqual([{ candidateId: "gov-1", number: 7, name: "ผู้ว่าฯ 7" }]);
    expect(council.chosen).toBe(NO_VOTE);
  });

  it("returns NoSelectionPendingError when there is no draft", async () => {
    const h = makeHarness();

    const result = await h.reviewBallot.execute({ voterId: VOTER, electionId: ELECTION });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().constructor.name).toBe("NoSelectionPendingError");
  });

  it("returns NotFoundError when no session exists", async () => {
    const h = makeHarness(null);

    const result = await h.reviewBallot.execute({ voterId: VOTER, electionId: ELECTION });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("NOT_FOUND");
  });
});
