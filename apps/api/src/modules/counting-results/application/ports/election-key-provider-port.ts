/**
 * ElectionKeyProviderPort (PROVIDED-for-downstream) — the published election
 * public key contract that counting-results PROVIDES to vote-crypto, REPLACING
 * vote-crypto's dev `StubElectionKeyProvider` (D3-3). The threshold public key
 * counting-results owns (Shamir-split, no single secret) is what voters use for
 * end-to-end ballot encryption and what the server uses to verify ballot proofs.
 *
 * The shape is intentionally structurally identical to vote-crypto's consumed
 * `ElectionKeyProviderPort`; the infrastructure `TrustedDealerKeyLifecycle`
 * (Wave 4) implements it, and the composition root (Wave 6) binds it to
 * vote-crypto's key-provider token at the app root.
 *
 * Pure TypeScript — no framework / IO imports.
 */

/** Published election public key + group parameters (no private material). */
export interface ElectionPublicKeyView {
  /** Election the key belongs to. */
  readonly electionId: string;
  /** Compressed-hex public key point (`pk = sk·G`). */
  readonly publicKeyHex: string;
  /** Encryption scheme identifier (e.g. "exponential-elgamal"). */
  readonly scheme: string;
  /** Elliptic curve identifier (e.g. "secp256k1"). */
  readonly curve: string;
}

/** Read-only provider of an election's threshold public key (PROVIDED to vote-crypto). */
export interface ElectionKeyProviderPort {
  /**
   * Returns the published threshold public key for `electionId`, or `null` when
   * no key is available yet. vote-crypto translates `null` into its own
   * key-unavailable error (fail-closed — cannot encrypt / verify).
   */
  getElectionPublicKey(electionId: string): Promise<ElectionPublicKeyView | null>;
}
