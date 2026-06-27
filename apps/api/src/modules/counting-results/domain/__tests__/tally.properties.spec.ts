import { describe, it, expect } from "vitest";
import fc from "fast-check";

import {
  encrypt,
  partialDecrypt,
  randomScalar,
  thresholdKeyPair,
  type Ciphertext,
  type Share,
} from "@election/crypto";

import { HomomorphicTally, type EncryptedBallot } from "../services/homomorphic-tally";
import { ThresholdCombiner } from "../services/threshold-combiner";

/**
 * P-CR2 — Tally correctness (homomorphic combine ↔ threshold decrypt) +
 * turnout reconciliation (correctness.md, US-014.1 / US-014.3).
 *
 * For any set of indicator ballots over a fixed candidate set: the per-candidate
 * totals obtained by `HomomorphicTally.perCandidate` then
 * `ThresholdCombiner.recover` (k-of-n) equal the true plaintext per-candidate
 * sums; and `sum(perCandidate) + noVote = ballotCount`.
 *
 * Fixtures use `thresholdKeyPair` + `partialDecrypt` from `@election/crypto`.
 * Pure domain logic only — no DB / network. crypto is heavy, so 100 runs.
 */

/** A plaintext ballot: the index of the chosen candidate, or `null` for no-vote. */
type PlainBallot = number | null;

/** Picks `k` distinct shares (the first k — any k-subset recovers the same value). */
function pickK(shares: readonly Share[], k: number): Share[] {
  return shares.slice(0, k);
}

/** Builds k partial decryptions of `ct.c1` from the first k trustee shares. */
function kPartials(ct: Ciphertext, shares: readonly Share[], k: number) {
  return pickK(shares, k).map((share) => partialDecrypt(share, ct.c1));
}

/**
 * Encrypts a plaintext ballot into an indicator vector of `candidateCount`
 * ciphertexts: a `1` for the chosen candidate (if any), `0` everywhere else.
 */
function encryptBallot(pk: Ciphertext["c1"], ballot: PlainBallot, candidateCount: number): EncryptedBallot {
  const cts: Ciphertext[] = [];
  for (let j = 0; j < candidateCount; j += 1) {
    const bit = ballot === j ? 1 : 0;
    cts.push(encrypt(pk, bit, randomScalar()));
  }
  return cts;
}

const scenarioArb = fc
  .record({
    k: fc.integer({ min: 2, max: 4 }),
    extra: fc.integer({ min: 0, max: 3 }),
    candidateCount: fc.integer({ min: 1, max: 4 }),
  })
  .chain(({ k, extra, candidateCount }) =>
    fc.record({
      k: fc.constant(k),
      n: fc.constant(k + extra),
      candidateCount: fc.constant(candidateCount),
      // Each ballot picks a candidate index 0..candidateCount-1, or -1 = no-vote.
      // At least one ballot: with zero ballots the candidate arity is undefined
      // (a degenerate tally), so per-candidate equality is not meaningful.
      ballots: fc.array(fc.integer({ min: -1, max: candidateCount - 1 }), {
        minLength: 1,
        maxLength: 12,
      }),
    }),
  );

describe("P-CR2: Tally correctness (homomorphic ↔ threshold-decrypt)", () => {
  it("per-candidate decrypted totals equal the true plaintext sums", () => {
    fc.assert(
      fc.property(scenarioArb, ({ k, n, candidateCount, ballots }) => {
        const { pk, shares } = thresholdKeyPair(undefined, k, n);

        const plainBallots: PlainBallot[] = ballots.map((b) => (b < 0 ? null : b));

        // Ground truth: count per candidate + no-vote.
        const expected = new Array<number>(candidateCount).fill(0);
        let noVote = 0;
        for (const b of plainBallots) {
          if (b === null) {
            noVote += 1;
          } else {
            expected[b] += 1;
          }
        }

        const encrypted = plainBallots.map((b) => encryptBallot(pk, b, candidateCount));
        const combined = HomomorphicTally.perCandidate(encrypted);

        const tallied = combined.map((ct) => {
          const result = ThresholdCombiner.recover(ct, kPartials(ct, shares, k), k);
          expect(result.isOk()).toBe(true);
          return result.unwrap();
        });

        expect(tallied).toEqual(expected);

        // Turnout reconciliation: sum(perCandidate) + noVote = ballotCount.
        const sum = tallied.reduce((a, b) => a + b, 0);
        expect(sum + noVote).toBe(plainBallots.length);
      }),
      { numRuns: 100 },
    );
  });

  it("any k-subset of trustees recovers the same totals (Lagrange independence)", () => {
    fc.assert(
      fc.property(
        fc.record({
          k: fc.integer({ min: 2, max: 3 }),
          extra: fc.integer({ min: 1, max: 3 }),
          votes: fc.array(fc.integer({ min: 0, max: 1 }), { minLength: 1, maxLength: 10 }),
        }),
        ({ k, extra, votes }) => {
          const n = k + extra;
          const { pk, shares } = thresholdKeyPair(undefined, k, n);

          // Single-candidate indicator ballots (0/1) → combined = sum of 1s.
          const expected = votes.reduce((a, b) => a + b, 0);
          const encrypted = votes.map((v) => [encrypt(pk, v, randomScalar())]);
          const combined = HomomorphicTally.perCandidate(encrypted)[0];

          // First k shares vs last k shares — both must recover `expected`.
          const firstK = shares.slice(0, k).map((s) => partialDecrypt(s, combined.c1));
          const lastK = shares.slice(n - k).map((s) => partialDecrypt(s, combined.c1));

          const r1 = ThresholdCombiner.recover(combined, firstK, k);
          const r2 = ThresholdCombiner.recover(combined, lastK, k);
          expect(r1.isOk() && r2.isOk()).toBe(true);
          expect(r1.unwrap()).toBe(expected);
          expect(r2.unwrap()).toBe(expected);
        },
      ),
      { numRuns: 100 },
    );
  });
});
