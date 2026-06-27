import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { reduceScalar } from "../curve";
import { encrypt, keygen } from "../elgamal";
import {
  proofFromJson,
  proofToJson,
  prove,
  verify,
  type DisjunctiveProof,
} from "./index";

/**
 * P-VC4 — Disjunctive Chaum-Pedersen NIZK completeness + soundness.
 *
 * Completeness: an honest proof for m ∈ allowed always verifies.
 * Soundness: a ciphertext encoding a value outside `allowed`, or a tampered
 * proof, never verifies (except with negligible probability).
 */
const KEYS = keygen(new TextEncoder().encode("p-vc4-deterministic-seed"));
const ALLOWED = [0, 1];
const runs = { numRuns: 100 } as const;
const rArb = fc.bigInt({ min: 1n, max: 2n ** 256n });

describe("P-VC4: disjunctive Chaum-Pedersen proof", () => {
  it("completeness: honest proof for m ∈ allowed verifies", () => {
    fc.assert(
      fc.property(fc.constantFrom(0, 1), rArb, (m, r) => {
        const ct = encrypt(KEYS.pk, m, r);
        const proof = prove(KEYS.pk, ct, m, r, ALLOWED);
        expect(verify(KEYS.pk, ct, proof, ALLOWED)).toBe(true);
      }),
      runs,
    );
  });

  it("completeness: survives JSON round-trip", () => {
    fc.assert(
      fc.property(fc.constantFrom(0, 1), rArb, (m, r) => {
        const ct = encrypt(KEYS.pk, m, r);
        const proof = prove(KEYS.pk, ct, m, r, ALLOWED);
        const restored = proofFromJson(proofToJson(proof));
        expect(verify(KEYS.pk, ct, restored, ALLOWED)).toBe(true);
      }),
      runs,
    );
  });

  it("soundness: ciphertext encoding a value ∉ allowed never verifies", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 50 }),
        fc.constantFrom(0, 1),
        rArb,
        (outOfSet, claim, r) => {
          // Encrypt a value outside the allowed set, then cheat by claiming an
          // allowed value with the real randomness.
          const ct = encrypt(KEYS.pk, outOfSet, r);
          const forged = prove(KEYS.pk, ct, claim, r, ALLOWED);
          expect(verify(KEYS.pk, ct, forged, ALLOWED)).toBe(false);
        },
      ),
      runs,
    );
  });

  it("soundness: tampering with a valid proof breaks verification", () => {
    fc.assert(
      fc.property(
        fc.constantFrom(0, 1),
        rArb,
        fc.nat({ max: 1 }),
        (m, r, which) => {
          const ct = encrypt(KEYS.pk, m, r);
          const proof = prove(KEYS.pk, ct, m, r, ALLOWED);
          const challenges = [...proof.challenges];
          const responses = [...proof.responses];
          if (which === 0) {
            challenges[0] = reduceScalar(challenges[0] + 1n);
          } else {
            responses[0] = reduceScalar(responses[0] + 1n);
          }
          const tampered: DisjunctiveProof = { challenges, responses };
          expect(verify(KEYS.pk, ct, tampered, ALLOWED)).toBe(false);
        },
      ),
      runs,
    );
  });

  it("soundness: a proof does not verify against a different ciphertext", () => {
    fc.assert(
      fc.property(fc.constantFrom(0, 1), rArb, rArb, (m, r1, r2) => {
        fc.pre(reduceScalar(r1) !== reduceScalar(r2));
        const ct = encrypt(KEYS.pk, m, r1);
        const proof = prove(KEYS.pk, ct, m, r1, ALLOWED);
        const otherCt = encrypt(KEYS.pk, m, r2);
        expect(verify(KEYS.pk, otherCt, proof, ALLOWED)).toBe(false);
      }),
      runs,
    );
  });
});
