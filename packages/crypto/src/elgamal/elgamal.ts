/**
 * Exponential (additively-homomorphic) ElGamal over the secp256k1 group.
 *
 * A plaintext `m` (a small non-negative vote count, typically 0 or 1) is lifted
 * into the exponent as `m·G`, so ciphertexts add component-wise:
 * `E(m1) ⊕ E(m2) = E(m1 + m2)`. This is the foundation for homomorphic tally +
 * threshold decryption at counting time.
 *
 * Ciphertext: `{ c1 = r·G, c2 = r·pk + m·G }`.
 * Decryption: `M = c2 - sk·c1 = m·G`, then recover `m` by a bounded brute-force
 * discrete log (vote counts live in a small range).
 *
 * Pure functions over `bigint` / curve points — no IO beyond CSPRNG seeding.
 */
import { DiscreteLogError, CryptoArgumentError, MalformedCiphertextError } from "../errors";
import {
  CURVE_ORDER,
  IDENTITY,
  G,
  mulG,
  pointFromHex,
  pointToHex,
  reduceScalar,
  scalarMul,
  randomScalar,
  bytesToScalar,
  type ECPoint,
} from "../curve";
import { sha256 } from "../primitives";

/** Default upper bound for the decryption discrete-log search. */
export const DEFAULT_MAX_VOTES = 5000;

/** An ElGamal keypair: secret scalar `sk` and public point `pk = sk·G`. */
export interface ElGamalKeyPair {
  /** Secret key scalar in `[1, n-1]`. Keep private. */
  readonly sk: bigint;
  /** Public key point `pk = sk·G`. */
  readonly pk: ECPoint;
}

/** An exponential-ElGamal ciphertext (a pair of curve points). */
export interface Ciphertext {
  /** `c1 = r·G` — the ephemeral randomness commitment. */
  readonly c1: ECPoint;
  /** `c2 = r·pk + m·G` — the blinded, lifted plaintext. */
  readonly c2: ECPoint;
}

/** JSON-safe ciphertext: both points as compressed hex strings. */
export interface CiphertextHex {
  readonly c1: string;
  readonly c2: string;
}

/**
 * Generates an ElGamal keypair. When `seed` is supplied the keypair is
 * deterministic (`sk = H(seed) mod (n-1) + 1`) — intended for reproducible
 * tests / dev fixtures, never for production keys.
 */
export function keygen(seed?: Uint8Array): ElGamalKeyPair {
  let sk: bigint;
  if (seed === undefined) {
    sk = randomScalar();
  } else {
    sk = (bytesToScalar(sha256(seed)) % (CURVE_ORDER - 1n)) + 1n;
  }
  return { sk, pk: mulG(sk) };
}

function assertMessage(m: number): void {
  if (!Number.isInteger(m) || m < 0) {
    throw new CryptoArgumentError(
      `ElGamal message must be a non-negative integer, got ${m}`,
    );
  }
}

/**
 * Encrypts `m` under `pk` with caller-supplied randomness `r` (reduced mod n;
 * must not be zero). Returns `{ c1 = r·G, c2 = r·pk + m·G }`.
 */
export function encrypt(pk: ECPoint, m: number, r: bigint): Ciphertext {
  assertMessage(m);
  const rr = reduceScalar(r);
  if (rr === 0n) {
    throw new CryptoArgumentError("ElGamal randomness r must be non-zero mod n");
  }
  return {
    c1: mulG(rr),
    c2: scalarMul(pk, rr).add(mulG(BigInt(m))),
  };
}

/**
 * Component-wise homomorphic combination: `combine([E(m1), E(m2), ...])`
 * decrypts to `m1 + m2 + ...`. An empty list yields the identity ciphertext
 * (which decrypts to `0`).
 */
export function combineHomomorphic(cts: readonly Ciphertext[]): Ciphertext {
  let c1: ECPoint = IDENTITY;
  let c2: ECPoint = IDENTITY;
  for (const ct of cts) {
    c1 = c1.add(ct.c1);
    c2 = c2.add(ct.c2);
  }
  return { c1, c2 };
}

/**
 * Decrypts `ct` with `sk`, recovering the integer plaintext via a bounded
 * brute-force discrete log over `0..maxVotes`. Throws {@link DiscreteLogError}
 * when no plaintext in range matches (wrong key / malformed / overflow).
 */
export function decrypt(
  sk: bigint,
  ct: Ciphertext,
  maxVotes: number = DEFAULT_MAX_VOTES,
): number {
  const target = ct.c2.subtract(scalarMul(ct.c1, sk));
  let acc: ECPoint = IDENTITY; // 0·G
  for (let m = 0; m <= maxVotes; m += 1) {
    if (acc.equals(target)) {
      return m;
    }
    acc = acc.add(G);
  }
  throw new DiscreteLogError(
    `No plaintext in range 0..${maxVotes} matches the ciphertext`,
  );
}

/** Serializes a ciphertext to compressed-hex form. Carries no plaintext. */
export function serializeCiphertext(ct: Ciphertext): CiphertextHex {
  return { c1: pointToHex(ct.c1), c2: pointToHex(ct.c2) };
}

/** Parses a compressed-hex ciphertext, validating both points lie on-curve. */
export function deserializeCiphertext(hex: CiphertextHex): Ciphertext {
  try {
    return { c1: pointFromHex(hex.c1), c2: pointFromHex(hex.c2) };
  } catch (cause) {
    throw new MalformedCiphertextError(
      "Ciphertext component is not a valid curve point",
      cause,
    );
  }
}

/** Serializes a public key point to compressed hex. */
export function serializePublicKey(pk: ECPoint): string {
  return pointToHex(pk);
}

/** Parses a compressed-hex public key, validating it lies on-curve. */
export function deserializePublicKey(hex: string): ECPoint {
  try {
    return pointFromHex(hex);
  } catch (cause) {
    throw new MalformedCiphertextError(
      "Public key is not a valid curve point",
      cause,
    );
  }
}
