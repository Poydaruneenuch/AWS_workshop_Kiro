/**
 * Unit tests — ReconcilePendingVotes use case (US-004).
 *
 * Uses the foundation InMemoryCentralPolling mock plus in-memory port fakes.
 * Covers RECONCILED vs DUPLICATE_DETECTED resolution, the audit/alert on a
 * booth conflict, leaving casts pending when central polling is unavailable,
 * and re-run idempotency (P-VR2). Runs in the `unit` Vitest project (no IO).
 */

import { describe, expect, it } from "vitest";

import { InMemoryCentralPolling } from "../../../../test/mocks/external";
import { VoteCastState, VoteCastStatus, VoteChannel } from "../../domain";
import { ReconcilePendingVotes } from "../index";
import {
  FakeClock,
  InMemoryVoteCastRepository,
  InMemoryVoterRepository,
  RecordingAuditWriter,
} from "./fakes";

const VOTER = "voter-1";
const ELECTION = "election-1";

function pendingCast(voterId = VOTER, electionId = ELECTION): VoteCastStatus {
  return VoteCastStatus.recordPending({
    id: `cast-${voterId}`,
    voterId,
    electionId,
    channel: VoteChannel.ONLINE,
    voteToken: null,
    recordedAt: new Date("2026-03-01T00:00:00.000Z"),
  });
}

function makeHarness(centralPolling = new InMemoryCentralPolling()) {
  const voters = new InMemoryVoterRepository();
  voters.seed(VOTER, "BKK-01");
  const voteCasts = new InMemoryVoteCastRepository();
  const auditWriter = new RecordingAuditWriter();
  const clock = new FakeClock();
  const reconcile = new ReconcilePendingVotes({
    centralPolling,
    voters,
    voteCasts,
    auditWriter,
    clock,
  });
  return { reconcile, centralPolling, voters, voteCasts, auditWriter };
}

describe("ReconcilePendingVotes", () => {
  it("resolves a pending cast to RECONCILED when there is no booth conflict", async () => {
    const h = makeHarness();
    const cast = pendingCast();
    h.voteCasts.seed(cast);

    const result = await h.reconcile.execute({ electionId: ELECTION });

    expect(result.isOk()).toBe(true);
    expect(result.unwrap()).toEqual({ scanned: 1, reconciled: 1, duplicatesDetected: 0 });
    expect(cast.state).toBe(VoteCastState.RECONCILED);
  });

  it("resolves to DUPLICATE_DETECTED on a booth conflict and writes an audit/alert", async () => {
    const centralPolling = new InMemoryCentralPolling({
      votedVoters: { [VOTER]: "polling-station" },
    });
    const h = makeHarness(centralPolling);
    const cast = pendingCast();
    h.voteCasts.seed(cast);

    const result = await h.reconcile.execute({ electionId: ELECTION });

    expect(result.unwrap()).toEqual({ scanned: 1, reconciled: 0, duplicatesDetected: 1 });
    expect(cast.state).toBe(VoteCastState.DUPLICATE_DETECTED);
    expect(h.auditWriter.actions()).toContain("DuplicateVoteDetected");
  });

  it("leaves a cast pending when central polling is unavailable", async () => {
    const centralPolling = new InMemoryCentralPolling({ unavailable: true });
    const h = makeHarness(centralPolling);
    const cast = pendingCast();
    h.voteCasts.seed(cast);

    const result = await h.reconcile.execute({ electionId: ELECTION });

    expect(result.unwrap()).toEqual({ scanned: 1, reconciled: 0, duplicatesDetected: 0 });
    expect(cast.state).toBe(VoteCastState.PENDING_RECONCILIATION);
  });

  it("is idempotent on re-run: terminal casts are no longer pending — P-VR2", async () => {
    const h = makeHarness();
    const cast = pendingCast();
    h.voteCasts.seed(cast);

    const first = (await h.reconcile.execute({ electionId: ELECTION })).unwrap();
    expect(first).toEqual({ scanned: 1, reconciled: 1, duplicatesDetected: 0 });

    const second = (await h.reconcile.execute({ electionId: ELECTION })).unwrap();
    expect(second).toEqual({ scanned: 0, reconciled: 0, duplicatesDetected: 0 });
    expect(cast.state).toBe(VoteCastState.RECONCILED);
  });

  it("returns a zero summary when there is nothing pending", async () => {
    const h = makeHarness();

    const result = await h.reconcile.execute();

    expect(result.unwrap()).toEqual({ scanned: 0, reconciled: 0, duplicatesDetected: 0 });
  });
});
