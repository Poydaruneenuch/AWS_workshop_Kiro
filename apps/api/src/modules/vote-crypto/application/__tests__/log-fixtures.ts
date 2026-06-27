/**
 * Test-only helper: append encrypted votes directly to an in-memory log.
 *
 * Builds {@link EncryptedVote} aggregates with structurally-valid (but
 * cryptographically arbitrary) ciphertext/proof shapes — the log store does NOT
 * verify proofs (that is the use case's job), so these fixtures are sufficient
 * for checkpoint / inclusion-proof tests. Runs in the `unit` Vitest project.
 */
import { BallotProof, EncryptedBallot, EncryptedVote, VoteToken } from "../../domain";
import type { InMemoryEncryptedVoteLog } from "./fakes";

const SUBMITTED_AT = new Date("2026-06-25T09:00:00.000Z");

/** Builds an {@link EncryptedVote} with a structurally-valid placeholder ballot. */
export function buildVote(voteToken: string, electionId = "election-1", districtCode = "BKK-01"): EncryptedVote {
  const ciphertext = EncryptedBallot.create({
    governor: { c1: `g1-${voteToken}`, c2: `g2-${voteToken}` },
    council: [{ c1: `k1-${voteToken}`, c2: `k2-${voteToken}` }],
  }).unwrap();
  const proof = BallotProof.create({
    governor: { challenges: ["1"], responses: ["2"] },
    council: [{ challenges: ["3"], responses: ["4"] }],
  }).unwrap();
  return EncryptedVote.create({
    voteToken: VoteToken.create(voteToken).unwrap(),
    electionId,
    districtCode,
    ciphertext,
    proof,
    submittedAt: SUBMITTED_AT,
  });
}

/** Appends a vote per token to the log, in order. */
export async function appendVotes(log: InMemoryEncryptedVoteLog, tokens: string[]): Promise<void> {
  for (const token of tokens) {
    await log.appendAtomic(buildVote(token));
  }
}
