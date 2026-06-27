/**
 * Unit tests — ConfirmBallot use case (US-008/US-009; correctness P-BV2/P-BV3).
 *
 * Covers the happy path (CONFIRMED + sealed + handed to vote-crypto + receipt +
 * both events published + draft consumed + audited), idempotent re-confirm
 * (same receipt, no re-publish/re-seal, no poll re-check — P-BV2), the poll
 * re-check (PollClosedError), the no-draft guard (NoSelectionPendingError), and
 * receipt/audit secrecy (no ballot content — P-BV3). Runs in the `unit` Vitest
 * project (no IO).
 */

import { describe, expect, it } from "vitest";

import { BallotKind, BallotSession, TrackingIdentifier, VotingReceipt } from "../../domain";
import { ConfirmBallot } from "../index";
import type { BallotChoice } from "../index";
import {
  FakeClock,
  FakeElectionConfigQuery,
  InMemoryBallotDraftStore,
  InMemoryBallotSessionRepository,
  InMemorySealedBallotRepository,
  InMemoryVotingReceiptRepository,
  RecordingAuditWriter,
  RecordingConfirmationConsumer,
  RecordingEventBus,
} from "./fakes";

const VOTER = "voter-1";
const ELECTION = "election-1";
const DISTRICT = "BKK-01";
const SEAT_COUNT = 3;

const DRAFT_CHOICES: BallotChoice[] = [
  { kind: BallotKind.GOVERNOR, candidateIds: ["gov-1"], noVote: false },
  { kind: BallotKind.COUNCIL, candidateIds: ["cou-1", "cou-2"], noVote: false },
];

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
  const electionConfig = new FakeElectionConfigQuery();
  const sessions = new InMemoryBallotSessionRepository();
  if (seedSession !== null) {
    sessions.seed(seedSession);
  }
  const drafts = new InMemoryBallotDraftStore();
  const sealedBallots = new InMemorySealedBallotRepository();
  const receipts = new InMemoryVotingReceiptRepository();
  const confirmationConsumer = new RecordingConfirmationConsumer();
  const eventBus = new RecordingEventBus();
  const auditWriter = new RecordingAuditWriter();
  const clock = new FakeClock();
  const confirmBallot = new ConfirmBallot({
    electionConfig,
    sessions,
    drafts,
    sealedBallots,
    receipts,
    confirmationConsumer,
    eventBus,
    auditWriter,
    clock,
  });
  return {
    confirmBallot,
    electionConfig,
    sessions,
    drafts,
    sealedBallots,
    receipts,
    confirmationConsumer,
    eventBus,
    auditWriter,
    clock,
  };
}

async function seedDraft(h: ReturnType<typeof makeHarness>, choices = DRAFT_CHOICES): Promise<void> {
  await h.drafts.save({ ballotSessionId: "bs-1", choices, savedAt: "2026-06-25T01:00:00.000Z" });
}

describe("ConfirmBallot", () => {
  it("confirms, seals, hands off to vote-crypto, issues a receipt, publishes events, and consumes the draft", async () => {
    const h = makeHarness();
    await seedDraft(h);

    const result = await h.confirmBallot.execute({ voterId: VOTER, electionId: ELECTION });

    expect(result.isOk()).toBe(true);
    const data = result.unwrap();
    expect(data.status).toBe("CONFIRMED");
    expect(data.idempotent).toBe(false);
    expect(data.receipt.trackingId).toMatch(/^[0-9a-f]{32}$/);
    expect(data.step.current).toBe(4);

    // Sealed + handed to the (stub) vote-crypto consumer.
    expect(h.sealedBallots.has("bs-1")).toBe(true);
    expect(h.confirmationConsumer.accepted).toHaveLength(1);
    expect(h.confirmationConsumer.accepted[0]!.ballotSessionId).toBe("bs-1");

    // Receipt persisted; both domain events published.
    expect(h.receipts.size()).toBe(1);
    expect(h.eventBus.names()).toEqual(
      expect.arrayContaining(["voting.ballot.confirmed", "voting.receipt.issued"]),
    );

    // Draft consumed; audited (no choices).
    expect(h.drafts.has("bs-1")).toBe(false);
    expect(h.auditWriter.actions()).toEqual(
      expect.arrayContaining(["BallotConfirmed", "ReceiptIssued"]),
    );
  });

  it("is idempotent: re-confirm returns the SAME receipt without re-publishing or re-checking the poll (P-BV2)", async () => {
    const h = makeHarness();
    await seedDraft(h);

    const first = (await h.confirmBallot.execute({ voterId: VOTER, electionId: ELECTION })).unwrap();
    const pollReadsAfterFirst = h.electionConfig.pollStatusReads;
    const eventsAfterFirst = h.eventBus.published.length;

    const second = (await h.confirmBallot.execute({ voterId: VOTER, electionId: ELECTION })).unwrap();

    expect(second.idempotent).toBe(true);
    expect(second.status).toBe("CONFIRMED");
    expect(second.receipt.trackingId).toBe(first.receipt.trackingId);
    // No new events and no extra poll re-check on the idempotent replay.
    expect(h.eventBus.published.length).toBe(eventsAfterFirst);
    expect(h.electionConfig.pollStatusReads).toBe(pollReadsAfterFirst);
  });

  it("rejects with PollClosedError when the poll closed mid-session (re-check, D3-4)", async () => {
    const h = makeHarness();
    await seedDraft(h);
    h.electionConfig.setVotingOpen(false);

    const result = await h.confirmBallot.execute({ voterId: VOTER, electionId: ELECTION });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().constructor.name).toBe("PollClosedError");
    expect(h.receipts.size()).toBe(0);
  });

  it("returns NoSelectionPendingError when there is no draft", async () => {
    const h = makeHarness();

    const result = await h.confirmBallot.execute({ voterId: VOTER, electionId: ELECTION });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().constructor.name).toBe("NoSelectionPendingError");
  });

  it("returns NotFoundError when no session exists", async () => {
    const h = makeHarness(null);

    const result = await h.confirmBallot.execute({ voterId: VOTER, electionId: ELECTION });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("NOT_FOUND");
  });

  it("loses the insert gate to a concurrent winner: replays its receipt, no duplicate publish/draft-drop/audit (P-BV2)", async () => {
    const h = makeHarness();
    await seedDraft(h);

    // Simulate a racing confirm that already won the receipt insert for this
    // session (both requests loaded the same DRAFT before either persisted).
    const winnerTracking = TrackingIdentifier.create("a".repeat(32)).unwrap();
    const winnerReceipt = VotingReceipt.issue(
      draftSession(),
      winnerTracking,
      new Date("2026-06-25T01:00:00.000Z"),
    );
    await h.receipts.save(winnerReceipt);

    const result = await h.confirmBallot.execute({ voterId: VOTER, electionId: ELECTION });

    expect(result.isOk()).toBe(true);
    const data = result.unwrap();
    expect(data.idempotent).toBe(true);
    expect(data.status).toBe("CONFIRMED");
    // Replays the winner's receipt rather than a freshly minted one.
    expect(data.receipt.trackingId).toBe("a".repeat(32));

    // MJ-4: the seal + hand-off happen BEFORE the receipt gate so the durable
    // voteToken can become the tracking id (US-015). Both are idempotent, so the
    // loser re-running them is harmless. The loser performs NO duplicate
    // user-visible effects: no events published, no draft consumed, no audit.
    expect(h.confirmationConsumer.accepted).toHaveLength(1);
    expect(h.sealedBallots.has("bs-1")).toBe(true);
    expect(h.eventBus.published).toHaveLength(0);
    expect(h.drafts.has("bs-1")).toBe(true);
    // Exactly one receipt exists for the session.
    expect(h.receipts.size()).toBe(1);
  });

  it("keeps the receipt and audit free of ballot content (secrecy, P-BV3)", async () => {
    const h = makeHarness();
    await seedDraft(h);

    const data = (await h.confirmBallot.execute({ voterId: VOTER, electionId: ELECTION })).unwrap();

    // Receipt projection exposes exactly trackingId + confirmedAt.
    expect(Object.keys(data.receipt).sort()).toEqual(["confirmedAt", "trackingId"]);

    // No candidate id leaks into the receipt, the audit metadata, or the events.
    const auditBlob = JSON.stringify(h.auditWriter.records);
    const eventBlob = JSON.stringify(h.eventBus.published);
    const receiptBlob = JSON.stringify(data.receipt);
    for (const candidateId of ["gov-1", "cou-1", "cou-2"]) {
      expect(auditBlob).not.toContain(candidateId);
      expect(eventBlob).not.toContain(candidateId);
      expect(receiptBlob).not.toContain(candidateId);
    }
  });
});
