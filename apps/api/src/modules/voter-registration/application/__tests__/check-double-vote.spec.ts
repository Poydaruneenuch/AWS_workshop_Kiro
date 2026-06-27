/**
 * Unit tests — CheckDoubleVote use case / provided DoubleVoteCheckPort
 * (US-003 / US-004).
 *
 * Uses the foundation InMemoryCentralPolling mock plus in-memory port fakes.
 * Covers ALLOWED / REJECTED_BOOTH / FALLBACK_PENDING and the unknown-voter
 * error. Runs in the `unit` Vitest project (no IO).
 */

import { describe, expect, it } from "vitest";

import { InMemoryCentralPolling } from "../../../../test/mocks/external";
import { CheckDoubleVote, DoubleVoteDecision } from "../index";
import { InMemoryVoterRepository } from "./fakes";

const VOTER = "voter-1";
const ELECTION = "election-1";

function makeHarness(centralPolling = new InMemoryCentralPolling()) {
  const voters = new InMemoryVoterRepository();
  voters.seed(VOTER, "BKK-01");
  const checkDoubleVote = new CheckDoubleVote({ centralPolling, voters });
  return { checkDoubleVote, centralPolling, voters };
}

describe("CheckDoubleVote", () => {
  it("returns ALLOWED when central polling reports no prior cast", async () => {
    const h = makeHarness();

    const result = await h.checkDoubleVote.checkAllowed(VOTER, ELECTION);

    expect(result.decision).toBe(DoubleVoteDecision.ALLOWED);
  });

  it("returns REJECTED_BOOTH when the voter already voted at a booth", async () => {
    const centralPolling = new InMemoryCentralPolling({
      votedVoters: { [VOTER]: "polling-station" },
    });
    const h = makeHarness(centralPolling);

    const result = await h.checkDoubleVote.checkAllowed(VOTER, ELECTION);

    expect(result.decision).toBe(DoubleVoteDecision.REJECTED_BOOTH);
    expect(result.channel).toBe("polling-station");
  });

  it("returns FALLBACK_PENDING on a central-polling timeout (does NOT reject)", async () => {
    const centralPolling = new InMemoryCentralPolling({ unavailable: true });
    const h = makeHarness(centralPolling);

    const result = await h.checkDoubleVote.checkAllowed(VOTER, ELECTION);

    expect(result.decision).toBe(DoubleVoteDecision.FALLBACK_PENDING);
  });

  it("throws NotFoundError when the voter is unknown", async () => {
    const h = makeHarness();

    await expect(h.checkDoubleVote.checkAllowed("voter-unknown", ELECTION)).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });
});
