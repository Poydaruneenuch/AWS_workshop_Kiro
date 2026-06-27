/**
 * VoteCryptoEncryptedVoteReaderBinding — implements counting-results'
 * CONSUMED {@link CountingEncryptedVoteReaderPort} by delegating to vote-crypto's
 * PROVIDED `EncryptedVoteReaderPort` (the `ENCRYPTED_VOTE_READER` provider,
 * foundation integration.md). It is the cross-unit seam that lets
 * counting-results read the identity-free encrypted-vote log + Merkle root for
 * threshold decryption + homomorphic tally (Wave 5).
 *
 * SHAPE ALIGNMENT (MJ-3, task 5.3): after the indicator-vector change,
 * vote-crypto's reader record exposes BOTH `governor` and `council` as
 * `CiphertextHex[]` indicator vectors (and the proofs likewise), exactly the
 * shape counting-results' {@link CountingEncryptedVoteReaderRecord} expects, so
 * this binding is a faithful per-record re-projection (defensive array copies,
 * no identity introduced — P-VC1).
 *
 * Outbound/composition adapter — framework imports are allowed here; it depends
 * only on the two abstract port contracts.
 */
import type {
  EncryptedVoteReaderPort as CountingEncryptedVoteReaderPort,
  EncryptedVoteReaderRecord as CountingEncryptedVoteReaderRecord,
} from "../../application/ports";
import type {
  EncryptedVoteReaderPort as VoteCryptoEncryptedVoteReaderPort,
  EncryptedVoteReaderRecord as VoteCryptoEncryptedVoteReaderRecord,
} from "../../../vote-crypto/application";

/** Re-projects a vote-crypto reader record into counting-results' record shape. */
function toCountingRecord(
  record: VoteCryptoEncryptedVoteReaderRecord,
): CountingEncryptedVoteReaderRecord {
  return {
    voteToken: record.voteToken,
    districtCode: record.districtCode,
    ciphertext: {
      governor: [...record.ciphertext.governor],
      council: [...record.ciphertext.council],
    },
    proof: {
      governor: [...record.proof.governor],
      council: [...record.proof.council],
    },
  };
}

/** counting-results `EncryptedVoteReaderPort` backed by vote-crypto's reader. */
export class VoteCryptoEncryptedVoteReaderBinding
  implements CountingEncryptedVoteReaderPort
{
  constructor(private readonly upstream: VoteCryptoEncryptedVoteReaderPort) {}

  /** Lists every encrypted vote for an election as counting-results records. */
  async listEncryptedVotes(
    electionId: string,
  ): Promise<CountingEncryptedVoteReaderRecord[]> {
    const records = await this.upstream.listEncryptedVotes(electionId);
    return records.map(toCountingRecord);
  }

  /** Current Merkle root over the election's encrypted-vote log leaf hashes. */
  async getMerkleRoot(electionId: string): Promise<string> {
    return this.upstream.getMerkleRoot(electionId);
  }
}
