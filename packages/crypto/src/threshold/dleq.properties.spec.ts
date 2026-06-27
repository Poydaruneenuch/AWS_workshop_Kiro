import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { G, mulG, reduceScalar, scalarMul } from "../curve";
import { encrypt, keygen } from "../elgamal";
import { Dleq } from "../proof";
import { ThresholdError, DiscreteLogError } from "../errors";
import {
  combinePartials,
  partialDecrypt,
  sharePublic,
  thresholdDecrypt,
  thresholdKeyPair,
  verifyPartial,
  type PartialShare,
} from "./index";

/**
 * P-CR4 — Verification soundness (DLEQ) + threshold round-trip.
 *
 * Completeness: an honest partial decryption verifies under its DLEQ proof, and
 * a k-of-n set of partials threshold-decrypts back to the original plaintext.
 * Soundness: a tampered partial or tampered proof never verifies.
 */
const runs = { numRuns: 100 } as const;
const rArb = fc.bigInt({ min: 1n, max: 2n ** 256n });

function seededSecret(tag: number): bigint {
  return keygen(new TextEncoder().encode(`p-cr4-secret-${tag}`)).sk;
}

describe("P-CR4: DLEQ partial-decryption soundness", () => {
  it("completeness: honest partial decryption verifies", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 5 }),
        fc.integer({ min: 0, max: 3 }),
        fc.integer({ min: 0, max: 1_000_000 }),
        rArb,
        fc.constantFrom(0, 1, 2),
        (k, extra, tag, r, m) => {
          const n = k + extra;
          const { pk, shares } = thresholdKeyPair(seededSecret(tag), k, n);
          const ct = encrypt(pk, m, r);
          const share = shares[0];
          const { partial, proof } = partialDecrypt(share, ct.c1);
          expect(verifyPartial(sharePublic(share), ct.c1, partial, proof)).toBe(
            true,
          );
        },
      ),
      runs,
    );
  });

  it("soundness: a tampered partial never verifies", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000 }),
        rArb,
        fc.constantFrom(0, 1),
        (tag, r, m) => {
          const { pk, shares } = thresholdKeyPair(seededSecret(tag), 2, 3);
          const ct = encrypt(pk, m, r);
          const share = shares[0];
          const { partial, proof } = partialDecrypt(share, ct.c1);
          const tampered = partial.add(G); // partial + G ≠ s·c1
          expect(
            verifyPartial(sharePublic(share), ct.c1, tampered, proof),
          ).toBe(false);
        },
      ),
      runs,
    );
  });

  it("soundness: a tampered proof never verifies", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 1_000_000 }),
        rArb,
        fc.constantFrom(0, 1),
        fc.boolean(),
        (tag, r, m, tweakChallenge) => {
          const { pk, shares } = thresholdKeyPair(seededSecret(tag), 2, 3);
          const ct = encrypt(pk, m, r);
          const share = shares[0];
          const { partial, proof } = partialDecrypt(share, ct.c1);
          const bad = tweakChallenge
            ? { challenge: reduceScalar(proof.challenge + 1n), response: proof.response }
            : { challenge: proof.challenge, response: reduceScalar(proof.response + 1n) };
          expect(verifyPartial(sharePublic(share), ct.c1, partial, bad)).toBe(
            false,
          );
        },
      ),
      runs,
    );
  });

  it("soundness: a proof from the wrong share public never verifies", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1_000_000 }), rArb, (tag, r) => {
        const { pk, shares } = thresholdKeyPair(seededSecret(tag), 2, 3);
        const ct = encrypt(pk, 1, r);
        const { partial, proof } = partialDecrypt(shares[0], ct.c1);
        const wrongPub = sharePublic(shares[1]);
        expect(verifyPartial(wrongPub, ct.c1, partial, proof)).toBe(false);
      }),
      runs,
    );
  });
});

describe("P-CR4: DLEQ generic equality-of-dlog", () => {
  it("verifies for arbitrary witness and bases", () => {
    fc.assert(
      fc.property(rArb, rArb, (x, b2) => {
        const basis1 = G;
        const basis2 = mulG(b2);
        const pub1 = scalarMul(basis1, x);
        const out2 = scalarMul(basis2, x);
        const proof = Dleq.prove(x, basis1, basis2);
        expect(Dleq.verify(pub1, basis1, basis2, out2, proof)).toBe(true);
      }),
      runs,
    );
  });

  it("survives JSON round-trip", () => {
    fc.assert(
      fc.property(rArb, (x) => {
        const basis2 = mulG(7n);
        const proof = Dleq.prove(x, G, basis2);
        const restored = Dleq.proofFromJson(Dleq.proofToJson(proof));
        const pub1 = scalarMul(G, x);
        const out2 = scalarMul(basis2, x);
        expect(Dleq.verify(pub1, G, basis2, out2, restored)).toBe(true);
      }),
      runs,
    );
  });
});

describe("P-CR4: threshold decryption round-trip", () => {
  it("k-of-n partials decrypt back to the plaintext", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 5 }),
        fc.integer({ min: 0, max: 3 }),
        fc.integer({ min: 0, max: 1_000_000 }),
        rArb,
        fc.integer({ min: 0, max: 25 }),
        (k, extra, tag, r, m) => {
          const n = k + extra;
          const { pk, shares } = thresholdKeyPair(seededSecret(tag), k, n);
          const ct = encrypt(pk, m, r);
          // Use exactly k partials (the first k shares).
          const partials: PartialShare[] = shares.slice(0, k).map((share) => {
            const { index, partial } = partialDecrypt(share, ct.c1);
            return { index, partial };
          });
          expect(thresholdDecrypt(ct, partials, k, 100)).toBe(m);
        },
      ),
      runs,
    );
  });

  it("fewer than k partials are rejected (fail-closed)", () => {
    const { pk, shares } = thresholdKeyPair(seededSecret(1), 3, 5);
    const ct = encrypt(pk, 4, 12345n);
    const partials: PartialShare[] = shares.slice(0, 2).map((share) => {
      const { index, partial } = partialDecrypt(share, ct.c1);
      return { index, partial };
    });
    expect(() => thresholdDecrypt(ct, partials, 3, 100)).toThrow(ThresholdError);
    expect(() => combinePartials(ct, partials, 3)).toThrow(ThresholdError);
  });

  it("duplicate trustee indices are rejected", () => {
    const { pk, shares } = thresholdKeyPair(seededSecret(2), 2, 3);
    const ct = encrypt(pk, 1, 999n);
    const one = partialDecrypt(shares[0], ct.c1);
    const partials: PartialShare[] = [
      { index: one.index, partial: one.partial },
      { index: one.index, partial: one.partial },
    ];
    expect(() => combinePartials(ct, partials, 2)).toThrow(ThresholdError);
  });

  it("any k-subset yields the same plaintext, and decrypt overflow throws", () => {
    const k = 3;
    const n = 5;
    const { pk, shares } = thresholdKeyPair(seededSecret(3), k, n);
    const ct = encrypt(pk, 9, 7n);
    const mk = (subset: number[]) =>
      subset.map((i) => {
        const { index, partial } = partialDecrypt(shares[i], ct.c1);
        return { index, partial };
      });
    expect(thresholdDecrypt(ct, mk([0, 1, 2]), k, 100)).toBe(9);
    expect(thresholdDecrypt(ct, mk([2, 3, 4]), k, 100)).toBe(9);
    // maxVotes too small -> discrete log out of range.
    expect(() => thresholdDecrypt(ct, mk([0, 2, 4]), k, 3)).toThrow(
      DiscreteLogError,
    );
  });

  it("partialDecrypt rejects an identity c1 basis", () => {
    const { shares } = thresholdKeyPair(seededSecret(4), 2, 3);
    const identity = scalarMul(G, 0n);
    expect(() => partialDecrypt(shares[0], identity)).toThrow();
  });
});
