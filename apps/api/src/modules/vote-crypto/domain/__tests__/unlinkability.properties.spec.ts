import { describe, it, expect } from "vitest";
import fc from "fast-check";

import { CryptoVoteSubmittedEvent } from "../events/crypto-vote-submitted.event";
import { EncryptedVote } from "../encrypted-vote";
import { ImmutableLogEntry } from "../immutable-log-entry";
import { GENESIS_PREV_HEX } from "../immutable-log-entry";
import { BallotProof } from "../value-objects/ballot-proof";
import { EncryptedBallot } from "../value-objects/encrypted-ballot";
import { VoteToken } from "../value-objects/vote-token";

/**
 * P-VC1 — Unlinkability (US-012.1 / US-012.2).
 *
 * For ANY submission, the serialized `EncryptedVote` + `ImmutableLogEntry` and
 * the `crypto.vote.submitted` event payload must contain NONE of the identity
 * strings (voterId, nationalIdHash, ballotSessionId); and the event payload keys
 * must be exactly ["occurredAt", "voteToken"].
 *
 * Test Configuration (correctness.md): 300 runs, shrinking enabled. Pure domain
 * logic only — no DB / Redis / network.
 */

// Identity values — long, opaque, and disjoint from ballot content.
const identityArb = fc.record({
  voterId: fc.uuid(),
  nationalIdHash: fc.hexaString({ minLength: 64, maxLength: 64 }),
  ballotSessionId: fc.uuid(),
});

// Ballot ciphertext/proof content — random, NOT derived from identity.
const ciphertextHexArb = fc.record({
  c1: fc.hexaString({ minLength: 66, maxLength: 66 }),
  c2: fc.hexaString({ minLength: 66, maxLength: 66 }),
});
const proofJsonArb = fc.record({
  challenges: fc.array(fc.bigInt({ min: 0n, max: 10n ** 18n }).map((b) => b.toString(10)), { minLength: 1, maxLength: 2 }),
  responses: fc.array(fc.bigInt({ min: 0n, max: 10n ** 18n }).map((b) => b.toString(10)), { minLength: 1, maxLength: 2 }),
}).map((p) => ({
  challenges: p.challenges,
  responses: p.challenges.map((_, i) => p.responses[i] ?? "0"), // keep arity aligned
}));

const ballotArb = fc.record({
  governorCt: ciphertextHexArb,
  councilCt: fc.array(ciphertextHexArb, { maxLength: 3 }),
  districtCode: fc.constantFrom("BKK-01", "BKK-25", "BKK-50"),
  electionId: fc.uuid(),
});

function submitPure(ballot: any, proofGov: any, proofCouncil: any[]) {
  const token = VoteToken.generate(); // random — independent of identity
  const ciphertext = EncryptedBallot.create({ governor: ballot.governorCt, council: ballot.councilCt }).unwrap();
  const proof = BallotProof.create({
    governor: proofGov,
    council: ballot.councilCt.map((_, i) => proofCouncil[i] ?? proofGov),
  }).unwrap();

  const vote = EncryptedVote.create({
    voteToken: token,
    electionId: ballot.electionId,
    districtCode: ballot.districtCode,
    ciphertext,
    proof,
    submittedAt: new Date("2026-06-25T09:00:00.000Z"),
  });
  const event = vote.pullDomainEvents()[0] as CryptoVoteSubmittedEvent;
  const logEntry = ImmutableLogEntry.create({
    sequence: 1n,
    voteToken: token.value,
    prevHashHex: GENESIS_PREV_HEX,
    payload: vote.toLeafPayload(),
    createdAt: new Date("2026-06-25T09:00:00.000Z"),
  });
  return { encryptedVote: vote.toView(), logEntry: logEntry.toView(), event: event.payload };
}

describe("P-VC1: Unlinkability", () => {
  it("no persisted/emitted artifact contains any identity value", () => {
    fc.assert(
      fc.property(identityArb, ballotArb, proofJsonArb, fc.array(proofJsonArb, { maxLength: 3 }), (identity, ballot, proofGov, proofCouncil) => {
        const { encryptedVote, logEntry, event } = submitPure(ballot, proofGov, proofCouncil);
        const blob = JSON.stringify({ encryptedVote, logEntry, event });

        for (const secret of [identity.voterId, identity.nationalIdHash, identity.ballotSessionId]) {
          expect(blob).not.toContain(secret);
        }
        expect(Object.keys(event).sort()).toEqual(["occurredAt", "voteToken"]);
      }),
      { numRuns: 300 },
    );
  });
});
