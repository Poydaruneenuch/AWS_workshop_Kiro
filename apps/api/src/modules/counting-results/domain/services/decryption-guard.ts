/**
 * Decryption guard — the pure no-decrypt-before-close + threshold precondition
 * (US-013.1 / US-013.3, backing P-CR3).
 *
 * Decryption of an election's homomorphic totals may proceed IF AND ONLY IF the
 * poll has closed AND at least `threshold` distinct trustee partial decryptions
 * have been collected. The guard is total and fail-closed: any other
 * combination returns `false`.
 *
 * Pure TypeScript — no framework / IO imports.
 */

/** Inputs to the {@link canDecrypt} guard. */
export interface CanDecryptInput {
  /** Whether the poll has closed (no more ballots accepted). */
  readonly pollClosed: boolean;
  /** Number of distinct trustee partial decryptions collected so far. */
  readonly partialsCollected: number;
  /** The `k`-of-`n` threshold (minimum partials required). */
  readonly threshold: number;
}

/**
 * Returns `true` iff `pollClosed && partialsCollected >= threshold` — the exact
 * precondition for threshold decryption. Fail-closed for every other input.
 */
export function canDecrypt(input: CanDecryptInput): boolean {
  return input.pollClosed && input.partialsCollected >= input.threshold;
}
