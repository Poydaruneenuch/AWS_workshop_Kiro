/**
 * Shamir secret sharing over the scalar field `GF(n)` of secp256k1, specialised
 * for **trusted-dealer threshold ElGamal**.
 *
 * A secret scalar `sk` (the ElGamal private key) is split into `n` shares such
 * that any `k` of them reconstruct `sk` (Lagrange interpolation at `x = 0`),
 * while any `k-1` reveal nothing. The dealer publishes the public key
 * `pk = sk·G` and each share's public point `s_i·G` (used to verify partial
 * decryptions). Shares are evaluated at `x = 1..n`; index `0` is reserved for
 * the secret itself and is never handed out.
 *
 * Pure functions over `bigint` / curve points — no IO beyond CSPRNG draws for
 * the polynomial coefficients.
 */
import { invert } from "@noble/curves/abstract/modular";

import { CryptoArgumentError } from "../errors";
import {
  CURVE_ORDER,
  mulG,
  randomScalar,
  reduceScalar,
  type ECPoint,
} from "../curve";
import { keygen } from "../elgamal";

/** A single Shamir share: the evaluation point `index` and value `s_index`. */
export interface Share {
  /** The share's `x` coordinate, in `1..n`. Index `0` is the secret itself. */
  readonly index: number;
  /** The share value `f(index) mod n`. Keep private (it backs a key share). */
  readonly value: bigint;
}

/** A trusted-dealer threshold keypair: public key plus the per-trustee shares. */
export interface ThresholdKeyPair {
  /** The election public key `pk = sk·G`. Published. */
  readonly pk: ECPoint;
  /** The `n` secret shares, one per trustee. Distributed privately. */
  readonly shares: readonly Share[];
  /** Each share's public point `s_i·G`, aligned with `shares`. Published. */
  readonly sharePublics: readonly ECPoint[];
}

function assertThreshold(k: number, n: number): void {
  if (!Number.isInteger(k) || !Number.isInteger(n)) {
    throw new CryptoArgumentError("threshold k and share count n must be integers");
  }
  if (k < 1) {
    throw new CryptoArgumentError(`threshold k must be >= 1, got ${k}`);
  }
  if (n < 1) {
    throw new CryptoArgumentError(`share count n must be >= 1, got ${n}`);
  }
  if (k > n) {
    throw new CryptoArgumentError(
      `threshold k (${k}) must not exceed share count n (${n})`,
    );
  }
}

/**
 * Splits `sk` into `n` shares with reconstruction threshold `k` using a random
 * degree-`(k-1)` polynomial whose constant term is `sk`, evaluated at
 * `x = 1..n`. Throws {@link CryptoArgumentError} unless `1 <= k <= n`.
 */
export function splitSecret(sk: bigint, k: number, n: number): Share[] {
  assertThreshold(k, n);
  const a0 = reduceScalar(sk);

  // Polynomial coefficients [a0, a1, ..., a_{k-1}] with a0 = sk.
  const coeffs: bigint[] = [a0];
  for (let i = 1; i < k; i += 1) {
    coeffs.push(randomScalar());
  }

  const shares: Share[] = [];
  for (let x = 1; x <= n; x += 1) {
    // Horner evaluation of f(x) mod n.
    const xb = BigInt(x);
    let acc = 0n;
    for (let i = coeffs.length - 1; i >= 0; i -= 1) {
      acc = reduceScalar(acc * xb + coeffs[i]);
    }
    shares.push({ index: x, value: acc });
  }
  return shares;
}

/**
 * Lagrange basis coefficient `λ_i` evaluated at `x = 0` for the given set of
 * share indices: `λ_i = Π_{j≠i} (-x_j) / (x_i - x_j) (mod n)`. Used to weight
 * shares (or partial decryptions) during reconstruction.
 *
 * Throws {@link CryptoArgumentError} if `indices` is empty, contains a
 * duplicate, contains a non-positive index, or does not contain `i`.
 */
export function lagrangeCoefficient(indices: number[], i: number): bigint {
  if (indices.length === 0) {
    throw new CryptoArgumentError("lagrangeCoefficient requires at least one index");
  }
  const seen = new Set<number>();
  for (const idx of indices) {
    if (!Number.isInteger(idx) || idx <= 0) {
      throw new CryptoArgumentError(`share index must be a positive integer, got ${idx}`);
    }
    if (seen.has(idx)) {
      throw new CryptoArgumentError(`duplicate share index ${idx}`);
    }
    seen.add(idx);
  }
  if (!seen.has(i)) {
    throw new CryptoArgumentError(`index ${i} is not among the provided indices`);
  }

  const xi = BigInt(i);
  let num = 1n;
  let den = 1n;
  for (const j of indices) {
    if (j === i) {
      continue;
    }
    const xj = BigInt(j);
    num = reduceScalar(num * reduceScalar(-xj));
    den = reduceScalar(den * reduceScalar(xi - xj));
  }
  return reduceScalar(num * invert(den, CURVE_ORDER));
}

/**
 * Reconstructs the secret `sk` from `>= k` shares via Lagrange interpolation at
 * `x = 0`. Intended for verification/tests and trusted-dealer flows. Throws
 * {@link CryptoArgumentError} for an empty or duplicate-index share set.
 *
 * Note: this performs reconstruction over **whatever shares are supplied** — it
 * does not know the original threshold `k`. Fewer than `k` shares interpolate a
 * different polynomial and yield a value `≠ sk` (the basis of P-CR1).
 */
export function recombineSecret(shares: Share[]): bigint {
  if (shares.length === 0) {
    throw new CryptoArgumentError("recombineSecret requires at least one share");
  }
  const indices = shares.map((s) => s.index);
  let acc = 0n;
  for (const share of shares) {
    const lambda = lagrangeCoefficient(indices, share.index);
    acc = reduceScalar(acc + lambda * reduceScalar(share.value));
  }
  return acc;
}

/** The public point of a share: `share.value·G`. Published for verification. */
export function sharePublic(share: Share): ECPoint {
  return mulG(share.value);
}

/**
 * Trusted-dealer threshold key generation. Splits `sk` (or a freshly generated
 * key when `sk` is omitted) into `n` shares with threshold `k`, returning the
 * election public key `pk = sk·G`, the shares, and their public points.
 *
 * @param sk - Optional secret key to split. When `undefined`, a random ElGamal
 *             key is generated. Supplying it supports deterministic test setup.
 * @param k  - Reconstruction threshold (`1 <= k <= n`).
 * @param n  - Number of shares / trustees.
 */
export function thresholdKeyPair(
  sk: bigint | undefined,
  k: number,
  n: number,
): ThresholdKeyPair {
  assertThreshold(k, n);
  const secret = sk === undefined ? keygen().sk : reduceScalar(sk);
  const shares = splitSecret(secret, k, n);
  return {
    pk: mulG(secret),
    shares,
    sharePublics: shares.map(sharePublic),
  };
}
