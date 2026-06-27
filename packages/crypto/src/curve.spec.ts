import { describe, expect, it } from "vitest";

import {
  CURVE_ORDER,
  G,
  IDENTITY,
  bytesToScalar,
  hashToScalar,
  mulG,
  pointFromHex,
  pointToBytes,
  pointToHex,
  randomScalar,
  reduceScalar,
  scalarMul,
  scalarToBytes,
} from "./curve";

describe("secp256k1 group helpers", () => {
  it("reduceScalar maps into [0, n-1]", () => {
    expect(reduceScalar(CURVE_ORDER)).toBe(0n);
    expect(reduceScalar(CURVE_ORDER + 5n)).toBe(5n);
    expect(reduceScalar(-1n)).toBe(CURVE_ORDER - 1n);
  });

  it("scalarMul tolerates a zero scalar and the identity point", () => {
    expect(scalarMul(G, 0n).equals(IDENTITY)).toBe(true);
    expect(scalarMul(G, CURVE_ORDER).equals(IDENTITY)).toBe(true);
    expect(scalarMul(IDENTITY, 5n).equals(IDENTITY)).toBe(true);
  });

  it("mulG(1) === G and mulG(0) === identity", () => {
    expect(mulG(1n).equals(G)).toBe(true);
    expect(mulG(0n).equals(IDENTITY)).toBe(true);
  });

  it("point hex/bytes round-trip", () => {
    const p = mulG(123456n);
    expect(pointFromHex(pointToHex(p)).equals(p)).toBe(true);
    expect(pointToBytes(p)).toHaveLength(33);
  });

  it("scalar/bytes round-trip (32-byte big-endian)", () => {
    const k = 0x0102030405n;
    const bytes = scalarToBytes(k);
    expect(bytes).toHaveLength(32);
    expect(bytesToScalar(bytes)).toBe(k);
  });

  it("hashToScalar is deterministic and reduced", () => {
    const a = hashToScalar(scalarToBytes(1n), scalarToBytes(2n));
    const b = hashToScalar(scalarToBytes(1n), scalarToBytes(2n));
    expect(a).toBe(b);
    expect(a).toBeLessThan(CURVE_ORDER);
  });

  it("randomScalar produces non-zero in-range scalars", () => {
    for (let i = 0; i < 16; i += 1) {
      const k = randomScalar();
      expect(k).toBeGreaterThan(0n);
      expect(k).toBeLessThan(CURVE_ORDER);
    }
  });
});
