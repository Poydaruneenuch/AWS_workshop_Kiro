/**
 * Unit tests — LoadBallot use case (US-007).
 *
 * Covers the poll-window gate (PollClosedError), per-district ballot assembly
 * (citywide GOVERNOR + the voter's COUNCIL, each with pick limits + no-vote
 * option), and DRAFT session resolution/creation (idempotent on
 * (voter, election)). Runs in the `unit` Vitest project (no IO).
 */

import { describe, expect, it } from "vitest";

import { BallotKind } from "../../domain";
import { LoadBallot } from "../index";
import {
  FakeClock,
  FakeElectionConfigQuery,
  InMemoryBallotSessionRepository,
  councilCandidate,
  governorCandidate,
} from "./fakes";

const VOTER = "voter-1";
const ELECTION = "election-1";
const DISTRICT = "BKK-01";
const SEAT_COUNT = 3;

function makeHarness() {
  const electionConfig = new FakeElectionConfigQuery();
  electionConfig.setCandidates([
    governorCandidate("gov-1", 1),
    governorCandidate("gov-2", 2),
    councilCandidate("cou-1", 1, DISTRICT),
    councilCandidate("cou-2", 2, DISTRICT),
    councilCandidate("other-1", 1, "BKK-99"),
  ]);
  const sessions = new InMemoryBallotSessionRepository();
  const clock = new FakeClock();
  const loadBallot = new LoadBallot({ electionConfig, sessions, clock });
  return { loadBallot, electionConfig, sessions, clock };
}

const request = { voterId: VOTER, electionId: ELECTION, districtCode: DISTRICT, seatCount: SEAT_COUNT };

describe("LoadBallot", () => {
  it("assembles GOVERNOR (citywide) + COUNCIL (district) ballots with pick limits and no-vote", async () => {
    const h = makeHarness();

    const result = await h.loadBallot.execute(request);

    expect(result.isOk()).toBe(true);
    const data = result.unwrap();
    expect(data.pollOpen).toBe(true);
    expect(data.districtCode).toBe(DISTRICT);

    const governor = data.ballots.find((b) => b.kind === BallotKind.GOVERNOR)!;
    const council = data.ballots.find((b) => b.kind === BallotKind.COUNCIL)!;

    expect(governor.maxSelections).toBe(1);
    expect(governor.noVoteOption).toBe(true);
    expect(governor.candidates.map((c) => c.candidateId)).toEqual(["gov-1", "gov-2"]);

    expect(council.maxSelections).toBe(SEAT_COUNT);
    expect(council.noVoteOption).toBe(true);
    // Only the voter's district COUNCIL candidates appear (not BKK-99).
    expect(council.candidates.map((c) => c.candidateId)).toEqual(["cou-1", "cou-2"]);
  });

  it("rejects with PollClosedError when voting is not open", async () => {
    const h = makeHarness();
    h.electionConfig.setVotingOpen(false);

    const result = await h.loadBallot.execute(request);

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr()).toBeInstanceOf(Object);
    expect(result.unwrapErr().constructor.name).toBe("PollClosedError");
  });

  it("creates a DRAFT session on first load and reuses it on subsequent loads (one per voter/election)", async () => {
    const h = makeHarness();

    const first = (await h.loadBallot.execute(request)).unwrap();
    const second = (await h.loadBallot.execute(request)).unwrap();

    expect(first.ballotSessionId).toBe(second.ballotSessionId);
    expect(h.sessions.size()).toBe(1);
  });
});
