/**
 * EncryptedVoteReaderPort (PROVIDED-for-downstream) — the read-only,
 * identity-free view of the encrypted-vote log that vote-crypto PROVIDES to
 * counting-results (foundation integration.md).
 *
 * counting-results consumes this (in-process, sync) to read encrypted votes per
 * election for threshold decryption + homomorphic tally, plus the published
 * Merkle root for universal verifiability. The projection is deliberately a
 * SUBSET — it exposes only `voteToken`, `districtCode`, `ciphertext`, and
 * `proof`; it NEVER exposes any identity (unlinkability — US-012.1 / P-VC1).
 *
 * The infrastructure adapter (`PrismaEncryptedVoteRepository`, Wave 4)
 * implements this alongside {@link EncryptedVoteLogRepository}; the composition
 * root exports it under the `ENCRYPTED_VOTE_READER` token for counting-results.
 *
 * Pure TypeScript — no framework / IO imports.
 */
import type { CiphertextHex, DisjunctiveProofJson } from "@election/crypto";

/**
 * One identity-free encrypted-vote record for counting / verification.
 *
 * MJ-3 (task 5.3): both `governor` and `council` are exposed as INDICATOR
 * VECTORS — one ciphertext per candidate slot — so counting-results can run its
 * per-candidate homomorphic tally directly (the shape matches counting-results'
 * own `EncryptedVoteReaderRecord`). The reader normalizes the legacy
 * single-governor ballots (a scalar `governor`) into a one-element array so the
 * downstream contract is uniformly an array regardless of which encoding the
 * ballot used (backward-compatible).
 */
export interface EncryptedVoteReaderRecord {
  /** Opaque, anonymous locator (carries no identity). */
  readonly voteToken: string;
  /** District the vote belongs to (per-district tally key). */
  readonly districtCode: string;
  /** Serialized ElGamal indicator-vector ciphertexts (governor[] + council[]). No plaintext. */
  readonly ciphertext: { readonly governor: CiphertextHex[]; readonly council: CiphertextHex[] };
  /** Serialized Chaum-Pedersen well-formedness proofs (governor[] + council[]). */
  readonly proof: { readonly governor: DisjunctiveProofJson[]; readonly council: DisjunctiveProofJson[] };
}

/** Read-only encrypted-vote view PROVIDED to counting-results. */
export interface EncryptedVoteReaderPort {
  /**
   * Lists every encrypted vote for an election as an identity-free record set
   * (for threshold decryption + tally). No ordering guarantee beyond what the
   * adapter provides.
   */
  listEncryptedVotes(electionId: string): Promise<EncryptedVoteReaderRecord[]>;

  /**
   * Returns the current Merkle root (lowercase-hex) over the election's
   * encrypted-vote log leaf hashes (universal verifiability).
   */
  getMerkleRoot(electionId: string): Promise<string>;
}
