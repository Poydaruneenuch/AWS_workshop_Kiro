/**
 * Unit tests — SelectChoices use case (US-008).
 *
 * Covers valid draft persistence, rule validation (P-BV1 via BallotSelectionRules
 * over the session's seatCount), the must-load-first guard (NotFoundError), and
 * post-confirm immutability (BallotAlreadyConfirmedError, P-BV2). Runs in the
 * `unit` Vitest project (no IO).
 */

import { describe, expect, it } from "vitest";

import { BallotKind, BallotSession, CandidateRef } from "../../domain";
import { SelectChoices } from "../index";
import { FakeClock, InMemoryBallotDraftStore, InMemoryBallotSessionRepository } from "./fakes";

const VOTER = "voter-1";
const ELECTION = "election-1";
const DISTRICT = "BKK-01";
const SEAT_COUNT = 2;

function draftSession(): BallotSession {
  return BallotSession.draft({
    id: "bs-1",
    voterId: VOTER,
    electionId: ELECTION,
    districtCode: DISTRICT,
    seatCount: SEAT_COUNT,
    createdAt: new Date("2026-06-25T00:00:00.000Z"),
  });
}

function makeHarness(seedSession: BallotSession | null = draftSession()) {
  const sessions = new InMemoryBallotSessionRepository();
  if (seedSession !== null) {
    sessions.seed(seedSession);
  }
  const drafts = new InMemoryBallotDraftStore();
  const clock = new FakeClock();
  const selectChoices = new SelectChoices({ sessions, drafts, clock });
  return { selectChoices, sessions, drafts, clock };
}

describe("SelectChoices", () => {
  it("validates and stores a valid draft", async () => {
    const h = makeHarness();

    const result = await h.selectChoices.execute({
      voterId: VOTER,
      electionId: ELECTION,
      selections: [
        { kind: BallotKind.GOVERNOR, candidateIds: ["gov-1"], noVote: false },
        { kind: BallotKind.COUNCIL, candidateIds: ["cou-1", "cou-2"], noVote: false },
      ],
    });

    expect(result.isOk()).toBe(true);
    expect(result.unwrap().saved).toBe(true);
    expect(result.unwrap().step.current).toBe(2);
    expect(h.drafts.has("bs-1")).toBe(true);
  });

  it("stores an abstain (no-vote) draft", async () => {
    const h = makeHarness();

    const result = await h.selectChoices.execute({
      voterId: VOTER,
      electionId: ELECTION,
      selections: [
        { kind: BallotKind.GOVERNOR, candidateIds: [], noVote: true },
        { kind: BallotKind.COUNCIL, candidateIds: [], noVote: true },
      ],
    });

    expect(result.isOk()).toBe(true);
  });

  it("rejects COUNCIL picks exceeding seatCount with InvalidSelectionError", async () => {
    const h = makeHarness();

    const result = await h.selectChoices.execute({
      voterId: VOTER,
      electionId: ELECTION,
      selections: [
        { kind: BallotKind.COUNCIL, candidateIds: ["c1", "c2", "c3"], noVote: false },
      ],
    });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().constructor.name).toBe("InvalidSelectionError");
    expect(h.drafts.has("bs-1")).toBe(false);
  });

  it("rejects abstain combined with a pick on the same ballot (mutually-exclusive)", async () => {
    const h = makeHarness();

    const result = await h.selectChoices.execute({
      voterId: VOTER,
      electionId: ELECTION,
      selections: [{ kind: BallotKind.GOVERNOR, candidateIds: ["gov-1"], noVote: true }],
    });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().constructor.name).toBe("InvalidSelectionError");
  });

  it("returns NotFoundError when no session exists (must load ballot first)", async () => {
    const h = makeHarness(null);

    const result = await h.selectChoices.execute({
      voterId: VOTER,
      electionId: ELECTION,
      selections: [{ kind: BallotKind.GOVERNOR, candidateIds: ["gov-1"], noVote: false }],
    });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("NOT_FOUND");
  });

  it("rejects selections on an already-confirmed session (P-BV2)", async () => {
    const confirmed = draftSession();
    confirmed.select({
      governorPicks: [CandidateRef.create("gov-1").unwrap()],
      councilPicks: [],
      govNoVote: false,
      councilNoVote: true,
    });
    confirmed.confirm(new Date("2026-06-25T01:00:00.000Z"));
    const h = makeHarness(confirmed);

    const result = await h.selectChoices.execute({
      voterId: VOTER,
      electionId: ELECTION,
      selections: [{ kind: BallotKind.GOVERNOR, candidateIds: ["gov-2"], noVote: false }],
    });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().constructor.name).toBe("BallotAlreadyConfirmedError");
  });
});
