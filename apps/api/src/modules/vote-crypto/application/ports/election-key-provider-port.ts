/**
 * ElectionKeyProviderPort (consumed) — supplies the election public key + group
 * params the client uses for end-to-end ballot encryption (US-011) and the
 * server uses to verify the disjunctive proofs before append (P-VC4).
 *
 * vote-crypto CONSUMES this port; it does not own the key material. A dev
 * `StubElectionKeyProvider` implements it now (Wave 5, D3-8); it is later
 * replaced by the threshold key published by counting-results / trustees. The
 * use cases program against this stable interface so the swap touches only
 * infrastructure.
 *
 * Pure TypeScript — no framework / IO imports.
 */

/** Published election public key + group parameters (no private material). */
export interface ElectionPublicKeyView {
  /** Election the key belongs to. */
  readonly electionId: string;
  /** Compressed-hex public key point. */
  readonly publicKeyHex: string;
  /** Encryption scheme identifier (e.g. "exponential-elgamal"). */
  readonly scheme: string;
  /** Elliptic curve identifier (e.g. "secp256k1"). */
  readonly curve: string;
}

/** Read-only provider of an election's public key (consumed by vote-crypto). */
export interface ElectionKeyProviderPort {
  /**
   * Returns the published public key for `electionId`, or `null` when no key is
   * available yet (no active election, or the provider is not ready). The use
   * cases translate `null` into the appropriate application error.
   */
  getElectionPublicKey(electionId: string): Promise<ElectionPublicKeyView | null>;
}
