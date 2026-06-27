/**
 * EncryptedVoteReaderPort (CONSUMED) — the read-only, identity-free view of the
 * encrypted-vote log that vote-crypto PROVIDES and counting-results CONSUMES
 * (foundation integration.md). The shape is re-declared here so the application
 * layer programs against a local contract; the composition root (Wave 5) binds
 * it to vote-crypto's `ENCRYPTED_VOTE_READER` token.
 *
 * Counting reads these records for threshold decryption + homomorphic tally,
 * plus the published Merkle root for universal verifiability (US-014). The
 * projection NEVER exposes any identity (unlinkability — P-VC1).
 *
 * NOTE (MJ-3 / design Risk #1, task 5.3): per-candidate counting requires the
 * GOVERNOR and COUNCIL components to be 0/1 INDICATOR VECTORS (one ciphertext
 * per candidate slot), so `governor` and `council` are BOTH `CiphertextHex[]`.
 * This matches the indicator-vector encoding the design mandates (P-CR2); the
 * vote-crypto reader binding adapts its records to this shape in Wave 5.
 *
 * Pure TypeScript — no framework / IO imports.
 */
import type { CiphertextHex, DisjunctiveProofJson } from "@election/crypto";

/** Serialized indicator-vector ciphertexts for one ballot (governor + council). */
export interface EncryptedVoteCiphertextView {
  /** GOVERNOR indicator vector — one ciphertext per governor candidate slot. */
  readonly governor: CiphertextHex[];
  /** COUNCIL indicator vector — one ciphertext per council candidate slot. */
  readonly council: CiphertextHex[];
}

/** Serialized well-formedness proofs aligned to {@link EncryptedVoteCiphertextView}. */
export interface EncryptedVoteProofView {
  /** Proofs for the GOVERNOR ciphertexts (aligned by index). */
  readonly governor: DisjunctiveProofJson[];
  /** Proofs for the COUNCIL ciphertexts (aligned by index). */
  readonly council: DisjunctiveProofJson[];
}

/** One identity-free encrypted-vote record for counting / verification. */
export interface EncryptedVoteReaderRecord {
  /** Opaque, anonymous locator (carries no identity). */
  readonly voteToken: string;
  /** District the vote belongs to (per-district council tally key). */
  readonly districtCode: string;
  /** Serialized indicator-vector ciphertexts (governor + council). No plaintext. */
  readonly ciphertext: EncryptedVoteCiphertextView;
  /** Serialized Chaum-Pedersen well-formedness proofs (already verified at append). */
  readonly proof: EncryptedVoteProofView;
}

/** Read-only encrypted-vote view CONSUMED from vote-crypto. */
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
