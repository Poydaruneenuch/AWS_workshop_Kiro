import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { CryptoArgumentError } from "../errors";
import { keygen } from "../elgamal";
import { mulG } from "../curve";
import {
  lagrangeCoefficient,
  recombineSecret,
  sharePublic,
  splitSecret,
  thresholdKeyPair,
  type Share,
} from "./index";

/**
 * P-CR1 — Threshold security & liveness (Shamir k-of-n).
 *
 * Liveness: any k-subset of shares recombines to the original sk, and the
 * reconstructed value is independent of which k-subset is chosen.
 * Security: any (k-1)-subset recombines to a value ≠ sk (with overwhelming
 * probability over the random polynomial coefficients).
 */
const runs = { numRuns: 100 } as const;

/** Deterministic secret per run so shrinking is reproducible. */
function seededSecret(tag: number): bigint {
  return keygen(new TextEncoder().encode(`p-cr1-secret-${tag}`)).sk;
}

/** Picks a size-`size` subset of `shares` chosen by `pick` (a permutation seed). */
function chooseSubset(shares: readonly Share[], size: number, pick: number): Share[] {
  const indexed = shares.map((s, i) => ({ s, key: (i + 1) * 2654435761 + pick }));
  indexed.sort((a, b) => (a.key % 9973) - (b.key % 9973));
  return indexed.slice(0, size).map((x) => x.s);
}

describe("P-CR1: Shamir threshold secret sharing", () => {
  it("any k-subset recombines to sk", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 5 }), // k
        fc.integer({ min: 0, max: 4 }), // extra -> n = k + extra
        fc.integer({ min: 0, max: 1_000_000 }), // secret tag
        fc.integer({ min: 0, max: 100 }), // subset pick
        (k, extra, tag, pick) => {
          const n = k + extra;
          const sk = seededSecret(tag);
          const shares = splitSecret(sk, k, n);
          const subset = chooseSubset(shares, k, pick);
          expect(recombineSecret(subset)).toBe(sk);
        },
      ),
      runs,
    );
  });

  it("recombination is independent of which k-subset is chosen", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 4 }),
        fc.integer({ min: 1, max: 4 }), // extra >= 1 so multiple subsets exist
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.integer({ min: 0, max: 100 }),
        fc.integer({ min: 0, max: 100 }),
        (k, extra, tag, pickA, pickB) => {
          const n = k + extra;
          const sk = seededSecret(tag);
          const shares = splitSecret(sk, k, n);
          const a = recombineSecret(chooseSubset(shares, k, pickA));
          const b = recombineSecret(chooseSubset(shares, k, pickB));
          expect(a).toBe(b);
          expect(a).toBe(sk);
        },
      ),
      runs,
    );
  });

  it("any (k-1)-subset does NOT recombine to sk", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 5 }), // k >= 2 so k-1 >= 1
        fc.integer({ min: 0, max: 4 }),
        fc.integer({ min: 0, max: 1_000_000 }),
        fc.integer({ min: 0, max: 100 }),
        (k, extra, tag, pick) => {
          const n = k + extra;
          const sk = seededSecret(tag);
          const shares = splitSecret(sk, k, n);
          const few = chooseSubset(shares, k - 1, pick);
          expect(recombineSecret(few)).not.toBe(sk);
        },
      ),
      runs,
    );
  });

  it("sharePublic(share) == share.value·G and matches thresholdKeyPair", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 5 }),
        fc.integer({ min: 0, max: 4 }),
        fc.integer({ min: 0, max: 1_000_000 }),
        (k, extra, tag) => {
          const n = k + extra;
          const sk = seededSecret(tag);
          const kp = thresholdKeyPair(sk, k, n);
          expect(kp.pk.equals(mulG(sk))).toBe(true);
          kp.shares.forEach((share, i) => {
            expect(sharePublic(share).equals(kp.sharePublics[i])).toBe(true);
          });
        },
      ),
      runs,
    );
  });
});

describe("Shamir argument validation", () => {
  it("rejects k < 1, n < 1, and k > n", () => {
    expect(() => splitSecret(7n, 0, 3)).toThrow(CryptoArgumentError);
    expect(() => splitSecret(7n, 1, 0)).toThrow(CryptoArgumentError);
    expect(() => splitSecret(7n, 4, 3)).toThrow(CryptoArgumentError);
    expect(() => splitSecret(7n, 1.5, 3)).toThrow(CryptoArgumentError);
  });

  it("k = 1 yields shares each equal to the secret", () => {
    const shares = splitSecret(42n, 1, 3);
    for (const share of shares) {
      expect(share.value).toBe(42n);
    }
    expect(recombineSecret([shares[0]])).toBe(42n);
  });

  it("k = n recombines only with all shares", () => {
    const sk = seededSecret(1);
    const shares = splitSecret(sk, 3, 3);
    expect(recombineSecret(shares)).toBe(sk);
    expect(recombineSecret(shares.slice(0, 2))).not.toBe(sk);
  });

  it("lagrangeCoefficient validates indices", () => {
    expect(() => lagrangeCoefficient([], 1)).toThrow(CryptoArgumentError);
    expect(() => lagrangeCoefficient([1, 1, 2], 1)).toThrow(CryptoArgumentError);
    expect(() => lagrangeCoefficient([1, 0], 1)).toThrow(CryptoArgumentError);
    expect(() => lagrangeCoefficient([1, 2], 3)).toThrow(CryptoArgumentError);
  });

  it("recombineSecret rejects an empty share set", () => {
    expect(() => recombineSecret([])).toThrow(CryptoArgumentError);
  });

  it("thresholdKeyPair generates a fresh key when sk is omitted", () => {
    const a = thresholdKeyPair(undefined, 2, 3);
    const b = thresholdKeyPair(undefined, 2, 3);
    expect(a.pk.equals(b.pk)).toBe(false);
    expect(recombineSecret(a.shares.slice(0, 2))).toBe(
      recombineSecret([a.shares[2], a.shares[0]]),
    );
  });
});
