import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { mulG, pointToHex, reduceScalar } from "../curve";
import {
  combineHomomorphic,
  decrypt,
  deserializeCiphertext,
  encrypt,
  keygen,
  serializeCiphertext,
} from "./index";

/**
 * P-VC3 — Encryption round-trip, homomorphic addition, and no-plaintext-leak
 * for exponential ElGamal. Deterministic seeded keypair keeps the property
 * reproducible (crypto ops are heavy → 100 runs).
 */
const KEYS = keygen(new TextEncoder().encode("p-vc3-deterministic-seed"));
const runs = { numRuns: 100 } as const;
const rArb = fc.bigInt({ min: 1n, max: 2n ** 256n });

describe("P-VC3: exponential ElGamal correctness", () => {
  it("(a) round-trips: decrypt(encrypt(m)) === m", () => {
    fc.assert(
      fc.property(fc.nat({ max: 8 }), rArb, (m, r) => {
        const ct = encrypt(KEYS.pk, m, r);
        expect(decrypt(KEYS.sk, ct)).toBe(m);
      }),
      runs,
    );
  });

  it("(b) is additively homomorphic: decrypt(combine(E(m1),E(m2))) === m1+m2", () => {
    fc.assert(
      fc.property(
        fc.nat({ max: 1 }),
        fc.nat({ max: 1 }),
        rArb,
        rArb,
        (m1, m2, r1, r2) => {
          const combined = combineHomomorphic([
            encrypt(KEYS.pk, m1, r1),
            encrypt(KEYS.pk, m2, r2),
          ]);
          expect(decrypt(KEYS.sk, combined)).toBe(m1 + m2);
        },
      ),
      runs,
    );
  });

  it("(c) serialized ciphertext does not leak the plaintext", () => {
    fc.assert(
      fc.property(fc.nat({ max: 8 }), rArb, (m, r) => {
        const ct = encrypt(KEYS.pk, m, r);
        const serialized = serializeCiphertext(ct);

        // Only opaque point material is present — no dedicated plaintext field.
        expect(Object.keys(serialized).sort()).toEqual(["c1", "c2"]);
        // c2 carries the plaintext (c2 = r·pk + m·G); it must stay blinded by
        // r·pk and never equal the lifted plaintext point m·G in the clear.
        // (m=0 lifts to the identity point, which has no encoding.)
        if (m > 0) {
          expect(serialized.c2).not.toBe(pointToHex(mulG(BigInt(m))));
        }
        // Round-trips back to the same points.
        const back = deserializeCiphertext(serialized);
        expect(decrypt(KEYS.sk, back)).toBe(m);
      }),
      runs,
    );
  });

  it("(d) is semantically secure: same m + different r → different ciphertext", () => {
    fc.assert(
      fc.property(fc.nat({ max: 8 }), rArb, rArb, (m, r1, r2) => {
        fc.pre(reduceScalar(r1) !== reduceScalar(r2));
        const a = serializeCiphertext(encrypt(KEYS.pk, m, r1));
        const b = serializeCiphertext(encrypt(KEYS.pk, m, r2));
        expect(a).not.toEqual(b);
      }),
      runs,
    );
  });
});
