/**
 * ElectionKeyLifecyclePort (CONSUMED) — read access to an election's threshold
 * key material (D3-3). counting-results OWNS the key lifecycle; the
 * infrastructure `TrustedDealerKeyLifecycle` (Wave 4) implements this port (it
 * Shamir-splits the secret, publishes the public key, and stores the per-trustee
 * shares encrypted at rest via KMS). The application layer only READS the
 * published, non-secret material it needs to verify and combine partials.
 *
 * The view carries NO secret share values — only the published public key, the
 * `k`-of-`n` parameters, and each trustee share's PUBLIC point (`s_i·G`), which
 * is exactly what {@link verifyPartial} needs to check a DLEQ proof.
 *
 * Pure TypeScript — depends only on the pure `@election/crypto` `ECPoint` type.
 */
import type { ECPoint } from "@election/crypto";

/** Published, non-secret threshold-key material for an election. */
export interface ThresholdKeyView {
  /** Election the key belongs to. */
  readonly electionId: string;
  /** Compressed-hex election public key (`pk = sk·G`) — published to vote-crypto. */
  readonly publicKeyHex: string;
  /** Reconstruction threshold `k` (minimum partials required). */
  readonly threshold: number;
  /** Total number of trustees `n`. */
  readonly trusteeCount: number;
  /**
   * Each trustee share's PUBLIC point `s_i·G`, keyed by the share's Shamir index
   * — the verification key for that trustee's DLEQ proofs (carries no secret).
   */
  readonly sharePublics: ReadonlyMap<number, ECPoint>;
}

/** Read-only access to an election's threshold key (consumed by counting-results). */
export interface ElectionKeyLifecyclePort {
  /**
   * Returns the published threshold-key material for `electionId`, or `null`
   * when no key has been generated yet (decryption / verification fail closed).
   */
  getThresholdKey(electionId: string): Promise<ThresholdKeyView | null>;
}
