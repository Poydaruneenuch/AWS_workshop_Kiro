/**
 * HomomorphicTally — pure domain service that aggregates encrypted indicator
 * ballots into per-candidate ciphertexts BEFORE any decryption (US-014.1 /
 * P-CR2). It relies on the additively-homomorphic property of exponential
 * ElGamal: combining the per-candidate ciphertexts of every ballot yields a
 * ciphertext that decrypts to the per-candidate plaintext SUM — without ever
 * decrypting an individual ballot (ballot secrecy, D3-2).
 *
 * Ballot model: each ballot is an indicator vector over a fixed, ordered set of
 * candidates — `ballot[j]` is `E(0|1)` for candidate `j` (exactly one `1` for a
 * vote, all `0` for a no-vote). All ballots in a group must share the same
 * candidate ordering / length.
 *
 * Encrypted votes arrive from vote-crypto as {@link CiphertextHex}; deserialize
 * at the edge via {@link HomomorphicTally.deserializeBallot} — the aggregation
 * itself works on {@link Ciphertext}.
 *
 * Pure TypeScript — wraps `@election/crypto` `combineHomomorphic`.
 */
import {
  combineHomomorphic,
  deserializeCiphertext,
  type Ciphertext,
  type CiphertextHex,
} from "@election/crypto";

import { ValidationError } from "../../../../core/domain";

/** A single ballot: an indicator-vector of per-candidate ciphertexts. */
export type EncryptedBallot = readonly Ciphertext[];

/**
 * Validates that every ballot has the same candidate-count (non-ragged). Throws
 * a {@link ValidationError} otherwise — a ragged group is a caller precondition
 * violation (mismatched candidate orderings), never valid tally input.
 */
function assertRectangular(ballots: readonly EncryptedBallot[]): number {
  const candidateCount = ballots[0].length;
  for (const ballot of ballots) {
    if (ballot.length !== candidateCount) {
      throw new ValidationError(
        "HomomorphicTally: all ballots must share the same candidate count (non-ragged indicator vectors)",
      );
    }
  }
  return candidateCount;
}

/** Pure per-candidate / per-position homomorphic aggregation helpers. */
export const HomomorphicTally = {
  /**
   * Column-wise homomorphic combination: given `ballots[i][j]` (ballot `i`,
   * candidate `j`), returns `result[j] = combineHomomorphic(ballots[*][j])` —
   * one aggregated ciphertext per candidate, in candidate order. An empty group
   * yields `[]`. Throws {@link ValidationError} on ragged input.
   */
  perCandidate(ballots: readonly EncryptedBallot[]): Ciphertext[] {
    if (ballots.length === 0) {
      return [];
    }
    const candidateCount = assertRectangular(ballots);
    const totals: Ciphertext[] = [];
    for (let j = 0; j < candidateCount; j += 1) {
      const column = ballots.map((ballot) => ballot[j]);
      totals.push(combineHomomorphic(column));
    }
    return totals;
  },

  /**
   * Citywide governor aggregation: combines the governor indicator vectors of
   * every ballot across all of Bangkok into per-candidate totals. Alias of
   * {@link HomomorphicTally.perCandidate} for the governor (single citywide)
   * position.
   */
  governorTotals(ballots: readonly EncryptedBallot[]): Ciphertext[] {
    return HomomorphicTally.perCandidate(ballots);
  },

  /**
   * Per-district council aggregation: for each district, combines that
   * district's council indicator ballots into per-candidate totals. Returns a
   * map keyed by district code (one entry per input district).
   */
  councilTotalsByDistrict(
    ballotsByDistrict: ReadonlyMap<string, readonly EncryptedBallot[]>,
  ): Map<string, Ciphertext[]> {
    const out = new Map<string, Ciphertext[]>();
    for (const [districtCode, ballots] of ballotsByDistrict) {
      out.set(districtCode, HomomorphicTally.perCandidate(ballots));
    }
    return out;
  },

  /**
   * Edge helper: deserialize a hex indicator ballot (as received from
   * vote-crypto) into curve-point {@link Ciphertext}s. Throws the crypto
   * package's `MalformedCiphertextError` on an off-curve / malformed point.
   */
  deserializeBallot(hexes: readonly CiphertextHex[]): Ciphertext[] {
    return hexes.map((hex) => deserializeCiphertext(hex));
  },
} as const;
