/**
 * VoteInclusionProofPort (CONSUMED) — the Merkle inclusion-proof query that
 * vote-crypto PROVIDES (via its `GetInclusionProof` use case) and
 * counting-results CONSUMES for individual verifiability (US-015). The shape is
 * re-declared here so the application layer programs against a LOCAL contract;
 * the composition root (Wave 5) binds it to vote-crypto's inclusion-proof
 * provider.
 *
 * A voter presents their opaque `trackingId` (= vote-crypto `voteToken`, MJ-4);
 * this port returns a proof that the encrypted vote is recorded in the
 * append-only log WITHOUT revealing any ballot content (P-VC1 / P-VC3). `null`
 * means the token is not in the bulletin board (→ NOT_FOUND at the interface).
 *
 * Pure TypeScript — no framework / IO imports.
 */
import type { ProofPath } from "@election/crypto";

/** A Merkle inclusion proof anchored to the current encrypted-vote log root. */
export interface VoteInclusionProofView {
  /** Current Merkle root (lowercase-hex) the proof verifies against. */
  readonly root: string;
  /** Sibling path proving the leaf's inclusion. */
  readonly proof: ProofPath;
  /** The proven leaf's hash (lowercase-hex) — carries no ballot content. */
  readonly leafHash: string;
}

/** Read-only inclusion-proof query CONSUMED from vote-crypto (US-015). */
export interface VoteInclusionProofPort {
  /**
   * Returns the inclusion proof for `voteToken` in `electionId`'s encrypted-vote
   * log, or `null` when the token is not present. Reveals only hashes + the
   * opaque token — never the ballot content.
   */
  getInclusionProof(electionId: string, voteToken: string): Promise<VoteInclusionProofView | null>;
}
