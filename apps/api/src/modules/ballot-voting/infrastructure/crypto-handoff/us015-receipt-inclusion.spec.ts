/**
 * Cross-unit test (MJ-4 / US-015, task 5.4) — the receipt tracking id is the
 * vote-crypto voteToken, and it verifies via the inclusion proof:
 *
 *   ConfirmBallot → VoteCryptoBallotConfirmationConsumer.acceptConfirmedBallot
 *   (submit encrypted vote) → receipt.trackingId === voteToken
 *   → GetInclusionProof(trackingId) succeeds (via the counting-results
 *     VoteCryptoInclusionProofBinding)
 *
 * Wires the REAL vote-crypto consumer + use cases over in-memory stores with the
 * ballot-voting confirm flow. Framework-free; runs in the `unit` project.
 */
import { describe, expect, it } from "vitest";

import { ConfirmBallot } from "../../application";
import type { BallotChoice } from "../../application";
import { BallotKind, BallotSession } from "../../domain";
import {
  FakeClock,
  FakeElectionConfigQuery,
  InMemoryBallotDraftStore,
  InMemoryBallotSessionRepository,
  InMemorySealedBallotRepository,
  InMemoryVotingReceiptRepository,
  RecordingAuditWriter,
  RecordingEventBus,
} from "../../application/__tests__/fakes";
import {
  GetInclusionProof,
  SubmitEncryptedVote,
} from "../../../vote-crypto/application";
import {
  InMemoryEncryptedVoteLog,
} from "../../../vote-crypto/application/__tests__/fakes";
import { StubElectionKeyProvider } from "../../../vote-crypto/infrastructure/key-provider";
import { VoteCryptoBallotConfirmationConsumer } from "../../../vote-crypto/infrastructure/ballot-handoff";
import { VoteCryptoInclusionProofBinding } from "../../../counting-results/infrastructure/bindings";

const VOTER = "voter-1";
const ELECTION = "election-1";
const DISTRICT = "BKK-01";
const SEAT_COUNT = 3;
const PEPPER = new TextEncoder().encode("us015-pepper-secret");
const ALLOWED_MAX = 15;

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

describe("US-015 — receipt trackingId = voteToken, verifiable via inclusion proof", () => {
  it("confirms, adopts the voteToken as the receipt trackingId, and proves inclusion", async () => {
    // -- vote-crypto side: real submit + inclusion-proof over one in-memory log.
    const keyProvider = new StubElectionKeyProvider();
    const voteLog = new InMemoryEncryptedVoteLog();
    const submitEncryptedVote = new SubmitEncryptedVote({
      keyProvider,
      voteLog,
      eventBus: new RecordingEventBus(),
      auditWriter: new RecordingAuditWriter(),
      clock: new FakeClock(),
    });
    const getInclusionProof = new GetInclusionProof({ voteLog });
    const consumer = new VoteCryptoBallotConfirmationConsumer({
      submitEncryptedVote,
      keyProvider,
      pepper: PEPPER,
      allowedMax: ALLOWED_MAX,
    });

    // -- ballot-voting side: confirm flow over in-memory fakes.
    const sessions = new InMemoryBallotSessionRepository();
    sessions.seed(draftSession());
    const drafts = new InMemoryBallotDraftStore();
    await drafts.save({
      ballotSessionId: "bs-1",
      choices: DRAFT_CHOICES,
      savedAt: "2026-06-25T01:00:00.000Z",
    });
    const receipts = new InMemoryVotingReceiptRepository();
    const confirmBallot = new ConfirmBallot({
      electionConfig: new FakeElectionConfigQuery(),
      sessions,
      drafts,
      sealedBallots: new InMemorySealedBallotRepository(),
      receipts,
      confirmationConsumer: consumer,
      eventBus: new RecordingEventBus(),
      auditWriter: new RecordingAuditWriter(),
      clock: new FakeClock(),
    });

    const result = await confirmBallot.execute({ voterId: VOTER, electionId: ELECTION });

    expect(result.isOk()).toBe(true);
    const trackingId = result.unwrap().receipt.trackingId;
    // MJ-4: the receipt tracking id is the vote-crypto voteToken (HMAC-SHA-256 hex).
    expect(trackingId).toMatch(/^[0-9a-f]{64}$/);

    // The persisted receipt carries the same durable locator.
    const persisted = await receipts.findByBallotSession("bs-1");
    expect(persisted?.trackingId.value).toBe(trackingId);

    // The encrypted vote is stored under that exact voteToken.
    expect(await voteLog.findByVoteToken(trackingId)).not.toBeNull();

    // US-015: the trackingId verifies via the vote-crypto inclusion proof, read
    // through counting-results' inclusion-proof binding.
    const inclusionBinding = new VoteCryptoInclusionProofBinding(getInclusionProof);
    const proof = await inclusionBinding.getInclusionProof(ELECTION, trackingId);
    expect(proof).not.toBeNull();
    expect(proof!.root).toMatch(/^[0-9a-f]{64}$/);

    // A bogus tracking id is not on the bulletin board (NotFoundError → null).
    expect(await inclusionBinding.getInclusionProof(ELECTION, "not-a-real-token")).toBeNull();
  });
});
