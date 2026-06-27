import { describe, it, expect } from "vitest";

import { CryptoVoteSubmittedEvent } from "../events/crypto-vote-submitted.event";
import { EncryptedVote } from "../encrypted-vote";
import { BallotProof } from "../value-objects/ballot-proof";
import { EncryptedBallot } from "../value-objects/encrypted-ballot";
import { VoteToken } from "../value-objects/vote-token";

const ballot = (): EncryptedBallot =>
  EncryptedBallot.create({ governor: { c1: "g1", c2: "g2" }, council: [{ c1: "k1", c2: "k2" }] }).unwrap();
const proof = (): BallotProof =>
  BallotProof.create({ governor: { challenges: ["1"], responses: ["2"] }, council: [{ challenges: ["3"], responses: ["4"] }] }).unwrap();

function input(token = "vt-1") {
  return {
    voteToken: VoteToken.create(token).unwrap(),
    electionId: "election-1",
    districtCode: "BKK-01",
    ciphertext: ballot(),
    proof: proof(),
    submittedAt: new Date("2026-06-25T09:00:00.000Z"),
  };
}

describe("EncryptedVote aggregate", () => {
  it("create records crypto.vote.submitted with only { voteToken, occurredAt }", () => {
    const vote = EncryptedVote.create(input("vt-create"));
    expect(vote.id).toBe("vt-create");
    expect(vote.voteToken.value).toBe("vt-create");

    const events = vote.pullDomainEvents();
    expect(events).toHaveLength(1);
    const event = events[0] as CryptoVoteSubmittedEvent;
    expect(event).toBeInstanceOf(CryptoVoteSubmittedEvent);
    expect(event.payload).toEqual({ voteToken: "vt-create", occurredAt: "2026-06-25T09:00:00.000Z" });
  });

  it("rehydrate records no domain event", () => {
    const vote = EncryptedVote.rehydrate(input("vt-rehydrate"));
    expect(vote.domainEvents).toHaveLength(0);
    expect(vote.electionId).toBe("election-1");
    expect(vote.districtCode).toBe("BKK-01");
  });

  it("exposes an identity-free view + a deterministic leaf payload", () => {
    const vote = EncryptedVote.rehydrate(input("vt-view"));
    expect(Object.keys(vote.toView()).sort()).toEqual([
      "ciphertext",
      "districtCode",
      "electionId",
      "proof",
      "submittedAt",
      "voteToken",
    ]);
    // Deterministic: same inputs → same leaf payload bytes.
    const a = EncryptedVote.rehydrate(input("vt-det")).toLeafPayload();
    const b = EncryptedVote.rehydrate(input("vt-det")).toLeafPayload();
    expect(Buffer.from(a).toString("hex")).toBe(Buffer.from(b).toString("hex"));
  });

  it("returns defensive copies of submittedAt", () => {
    const vote = EncryptedVote.rehydrate(input());
    const first = vote.submittedAt;
    first.setFullYear(1900);
    expect(vote.submittedAt.getFullYear()).toBe(2026);
  });
});
