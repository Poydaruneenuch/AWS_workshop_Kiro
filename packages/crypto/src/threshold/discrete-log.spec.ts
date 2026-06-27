import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { DiscreteLogError } from "../errors";
import { decrypt, encrypt, keygen } from "../elgamal";
import { IDENTITY, mulG } from "../curve";
import {
  MAX_TALLY,
  discreteLog,
  liftToPoint,
  partialDecryptChecked,
  sharePublic,
  thresholdKeyPair,
} from "./index";

const seed = new TextEncoder().encode("bsgs-unit-seed");

describe("baby-step giant-step discrete log", () => {
  it("recovers m = 0 (identity)", () => {
    expect(discreteLog(IDENTITY, 100)).toBe(0);
    expect(discreteLog(liftToPoint(0), 100)).toBe(0);
  });

  it("recovers assorted small values", () => {
    for (const m of [1, 2, 3, 7, 16, 17, 99, 100]) {
      expect(discreteLog(mulG(BigInt(m)), 100)).toBe(m);
    }
  });

  it("recovers a value at the exact bound", () => {
    expect(discreteLog(mulG(1000n), 1000)).toBe(1000);
  });

  it("recovers larger values near a test bound", () => {
    for (const m of [5000, 9999, 10000, 12345, 65536]) {
      expect(discreteLog(mulG(BigInt(m)), 70000)).toBe(m);
    }
  });

  it("throws DiscreteLogError when m exceeds the bound", () => {
    expect(() => discreteLog(mulG(101n), 100)).toThrow(DiscreteLogError);
    expect(() => discreteLog(mulG(50n), 10)).toThrow(DiscreteLogError);
  });

  it("rejects a negative or non-integer bound", () => {
    expect(() => discreteLog(mulG(1n), -1)).toThrow(DiscreteLogError);
    expect(() => discreteLog(mulG(1n), 1.5)).toThrow(DiscreteLogError);
  });

  it("matches the linear ElGamal decrypt for small m", () => {
    const { pk, sk } = keygen(seed);
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 200 }),
        fc.bigInt({ min: 1n, max: 2n ** 200n }),
        (m, r) => {
          const ct = encrypt(pk, m, r);
          const linear = decrypt(sk, ct, 200);
          const point = ct.c2.subtract(ct.c1.multiply(sk));
          expect(discreteLog(point, 200)).toBe(linear);
          expect(discreteLog(point, 200)).toBe(m);
        },
      ),
      { numRuns: 50 },
    );
  });

  it("exposes a millions-scale MAX_TALLY default", () => {
    expect(MAX_TALLY).toBe(5_000_000);
    // A mid-range value is recoverable against the production bound.
    expect(discreteLog(mulG(1_234_567n), MAX_TALLY)).toBe(1_234_567);
  });
});

describe("partialDecryptChecked", () => {
  it("returns a self-verified partial decryption", () => {
    const { pk, shares } = thresholdKeyPair(keygen(seed).sk, 2, 3);
    const ct = encrypt(pk, 1, 4321n);
    const result = partialDecryptChecked(shares[0], ct.c1);
    expect(result.index).toBe(shares[0].index);
    // Equivalent to sharePublic(share) check.
    expect(sharePublic(shares[0]).equals(mulG(shares[0].value))).toBe(true);
    expect(result.partial.equals(ct.c1.multiply(shares[0].value))).toBe(true);
  });
});
