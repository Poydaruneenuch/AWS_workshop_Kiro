/**
 * Unit tests — MarkVoteCast use case (US-003).
 *
 * Uses the foundation InMemoryCentralPolling mock plus in-memory port fakes.
 * Covers CONFIRMED vs PENDING_RECONCILIATION recording, idempotency (P-VR1),
 * event publication, and the unknown-voter error. Runs in the `unit` Vitest
 * project (no IO).
 */

import { describe, expect, it } from "vitest";

import { InMemoryCentralPolling } from "../../../../test/mocks/external";
import { VoteCastState } from "../../domain";
import { MarkVoteCast } from "../index";
import {
  FakeClock,
  InMemoryVoteCastRepository,
  InMemoryVoterRepository,
  RecordingAuditWriter,
  RecordingEventBus,
} from "./fakes";

const VOTER = "voter-1";
const ELECTION = "election-1";

function makeHarness(centralPolling = new InMemoryCentralPolling()) {
  const voters = new InMemoryVoterRepository();
  voters.seed(VOTER, "BKK-01");
  const voteCasts = new InMemoryVoteCastRepository();
  const eventBus = new RecordingEventBus();
  const auditWriter = new RecordingAuditWriter();
  const clock = new FakeClock();
  const markVoteCast = new MarkVoteCast({
    centralPolling,
    voters,
    voteCasts,
    eventBus,
    auditWriter,
    clock,
  });
  return { markVoteCast, centralPolling, voters, voteCasts, eventBus, auditWriter, clock };
}

describe("MarkVoteCast", () => {
  it("records a CONFIRMED cast when central polling acknowledges, and publishes the event", async () => {
    const h = makeHarness();

    const result = await h.markVoteCast.execute({
      voterId: VOTER,
      electionId: ELECTION,
      voteToken: "vt-1",
    });

    expect(result.isOk()).toBe(true);
    const outcome = result.unwrap();
    expect(outcome.state).toBe(VoteCastState.CONFIRMED);
    expect(outcome.idempotent).toBe(false);

    expect(h.eventBus.names()).toContain("registration.vote.cast-recorded");
    expect(h.auditWriter.actions()).toContain("VoteCastRecorded");
  });

  it("records PENDING_RECONCILIATION when central polling is unavailable (fallback)", async () => {
    const centralPolling = new InMemoryCentralPolling({ unavailable: true });
    const h = makeHarness(centralPolling);

    const outcome = (
      await h.markVoteCast.execute({ voterId: VOTER, electionId: ELECTION, voteToken: "vt-1" })
    ).unwrap();

    expect(outcome.state).toBe(VoteCastState.PENDING_RECONCILIATION);
    expect(outcome.idempotent).toBe(false);
  });

  it("is idempotent: a second call records nothing new and publishes once — P-VR1", async () => {
    const h = makeHarness();

    const first = (
      await h.markVoteCast.execute({ voterId: VOTER, electionId: ELECTION, voteToken: "vt-1" })
    ).unwrap();
    expect(first.idempotent).toBe(false);

    const second = (
      await h.markVoteCast.execute({ voterId: VOTER, electionId: ELECTION, voteToken: "vt-2" })
    ).unwrap();
    expect(second.idempotent).toBe(true);
    expect(second.state).toBe(VoteCastState.CONFIRMED);

    // Exactly one cast-recorded event was published across both calls.
    const recorded = h.eventBus.names().filter((n) => n === "registration.vote.cast-recorded");
    expect(recorded).toHaveLength(1);
  });

  it("returns NotFoundError when the voter is unknown", async () => {
    const h = makeHarness();

    const result = await h.markVoteCast.execute({ voterId: "voter-unknown", electionId: ELECTION });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("NOT_FOUND");
  });
});
