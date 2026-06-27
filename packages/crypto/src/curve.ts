/**
 * secp256k1 group helpers shared by the exponential-ElGamal and Chaum-Pedersen
 * primitives.
 *
 * Pure wrappers over `@noble/curves` secp256k1. The group is written additively
 * here (point addition = the group operation, scalar multiplication = "raising
 * to a power"), matching the exponential-ElGamal convention where a plaintext
 * `m` is lifted into the exponent as `m·G`.
 */
import { mod } from "@noble/curves/abstract/modular";
import type { ProjPointType } from "@noble/curves/abstract/weierstrass";
import { secp256k1 } from "@noble/curves/secp256k1";

import { sha256 } from "./primitives";

const ProjectivePoint = secp256k1.ProjectivePoint;

/** A point on the secp256k1 curve (projective coordinates). */
export type ECPoint = ProjPointType<bigint>;

/** The curve's prime group order `n` (number of points in the prime subgroup). */
export const CURVE_ORDER = secp256k1.CURVE.n;

/** The standard base point / generator `G`. */
export const G: ECPoint = ProjectivePoint.BASE;

/** The identity element (point at infinity), i.e. `0·G`. */
export const IDENTITY: ECPoint = ProjectivePoint.ZERO;

/** Reduces an arbitrary integer into the scalar field `[0, n-1]`. */
export function reduceScalar(k: bigint): bigint {
  return mod(k, CURVE_ORDER);
}

/**
 * Scalar multiplication `k·P` that tolerates `k ≡ 0` and the identity point
 * (`@noble`'s `multiply` rejects a zero scalar). Reduces `k` mod `n` first.
 */
export function scalarMul(p: ECPoint, k: bigint): ECPoint {
  const s = reduceScalar(k);
  if (s === 0n || p.equals(IDENTITY)) {
    return IDENTITY;
  }
  return p.multiply(s);
}

/** Lifts a scalar into the group as `k·G`. */
export function mulG(k: bigint): ECPoint {
  return scalarMul(G, k);
}

/** Encodes a point as a compressed (33-byte) lowercase hex string. */
export function pointToHex(p: ECPoint): string {
  return p.toHex(true);
}

/** Compressed point bytes (33 bytes). */
export function pointToBytes(p: ECPoint): Uint8Array {
  return p.toRawBytes(true);
}

/**
 * Decodes a compressed/uncompressed point hex, validating it lies on the curve.
 * Throws the raw `@noble` error on failure — callers translate to a typed error.
 */
export function pointFromHex(hex: string): ECPoint {
  return ProjectivePoint.fromHex(hex);
}

/** Generates a uniformly random non-zero scalar in `[1, n-1]`. */
export function randomScalar(): bigint {
  return secp256k1.utils.normPrivateKeyToScalar(
    secp256k1.utils.randomPrivateKey(),
  );
}

/** 32-byte big-endian encoding of a scalar (for transcript hashing). */
export function scalarToBytes(k: bigint): Uint8Array {
  const out = new Uint8Array(32);
  let v = reduceScalar(k);
  for (let i = 31; i >= 0; i -= 1) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

/** Interprets big-endian bytes as a non-negative integer. */
export function bytesToScalar(bytes: Uint8Array): bigint {
  let v = 0n;
  for (const b of bytes) {
    v = (v << 8n) | BigInt(b);
  }
  return v;
}

/**
 * Fiat-Shamir challenge: SHA-256 over the concatenated transcript reduced into
 * the scalar field. Deterministic — same transcript yields the same challenge.
 */
export function hashToScalar(...chunks: Uint8Array[]): bigint {
  let total = 0;
  for (const c of chunks) {
    total += c.length;
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.length;
  }
  return reduceScalar(bytesToScalar(sha256(buf)));
}
