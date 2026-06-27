/**
 * Chaum-Pedersen NIZK for **equality of discrete logarithms** (DLEQ).
 *
 * Proves, in zero knowledge, that two group elements share the same discrete
 * log relative to two (possibly different) bases:
 *
 *   `pub1 = x·basis1`  AND  `out2 = x·basis2`   for the same witness `x`.
 *
 * This is the verifiable-decryption building block for threshold ElGamal: a
 * trustee holding a key share `s` publishes `partial = s·c1` together with a
 * DLEQ proof that `log_G(s·G) = log_{c1}(s·c1)` — i.e. the partial decryption
 * was computed with the same share that backs the trustee's published share
 * public key. Anyone can verify without learning `s` (universal verifiability).
 *
 * Non-interactive via Fiat-Shamir: the challenge is `SHA-256` over the full
 * transcript (`basis1, pub1, basis2, out2, commitment1, commitment2`). The
 * proof carries the challenge `c` and response `s`; the verifier reconstructs
 * both commitments and checks the recomputed challenge matches.
 *
 * Pure functions over `bigint` / curve points — no IO.
 */
import { CryptoArgumentError, MalformedProofError } from "../errors";
import {
  CURVE_ORDER,
  IDENTITY,
  hashToScalar,
  pointToBytes,
  reduceScalar,
  randomScalar,
  scalarMul,
  type ECPoint,
} from "../curve";

const DOMAIN = new TextEncoder().encode("election/chaum-pedersen/dleq/v1");

/**
 * A DLEQ proof: the Fiat-Shamir challenge `c` and the Schnorr-style response
 * `s = w + c·x (mod n)` for a single shared witness `x`.
 */
export interface DleqProof {
  /** Fiat-Shamir challenge `c ∈ [0, n-1]`. */
  readonly challenge: bigint;
  /** Response `s = w + c·x (mod n)`. */
  readonly response: bigint;
}

/** JSON-safe DLEQ proof: scalars rendered as decimal strings. */
export interface DleqProofJson {
  readonly challenge: string;
  readonly response: string;
}

/** Fiat-Shamir challenge binding both bases, both outputs, and both commitments. */
function dleqChallenge(
  basis1: ECPoint,
  pub1: ECPoint,
  basis2: ECPoint,
  out2: ECPoint,
  t1: ECPoint,
  t2: ECPoint,
): bigint {
  return hashToScalar(
    DOMAIN,
    pointToBytes(basis1),
    pointToBytes(pub1),
    pointToBytes(basis2),
    pointToBytes(out2),
    pointToBytes(t1),
    pointToBytes(t2),
  );
}

/**
 * Produces a DLEQ proof that `pub1 = x·basis1` and `out2 = x·basis2` for the
 * same witness `x`. The caller supplies `x`, `basis1`, and `basis2`; the
 * statement points `pub1`/`out2` are derived as `x·basis1` / `x·basis2` so the
 * transcript is bound to the actual witness.
 *
 * The proof is only sound when `x` is the true shared discrete log — the
 * verifier rejects any inconsistent statement.
 */
function prove(x: bigint, basis1: ECPoint, basis2: ECPoint): DleqProof {
  const witness = reduceScalar(x);
  const pub1 = scalarMul(basis1, witness);
  const out2 = scalarMul(basis2, witness);

  // Honest commitments with a fresh nonce w.
  const w = randomScalar();
  const t1 = scalarMul(basis1, w);
  const t2 = scalarMul(basis2, w);

  const c = dleqChallenge(basis1, pub1, basis2, out2, t1, t2);
  const response = reduceScalar(w + c * witness);
  return { challenge: c, response };
}

/**
 * Verifies a DLEQ proof that `pub1` and `out2` share a discrete log relative to
 * `basis1` and `basis2`. Reconstructs the commitments as
 * `t1' = s·basis1 - c·pub1`, `t2' = s·basis2 - c·out2`, then recomputes the
 * challenge and checks equality. Returns `false` for any mismatch — never
 * throws on a well-formed-but-invalid proof.
 */
function verify(
  pub1: ECPoint,
  basis1: ECPoint,
  basis2: ECPoint,
  out2: ECPoint,
  proof: DleqProof,
): boolean {
  const c = reduceScalar(proof.challenge);
  const s = reduceScalar(proof.response);
  const t1 = scalarMul(basis1, s).subtract(scalarMul(pub1, c));
  const t2 = scalarMul(basis2, s).subtract(scalarMul(out2, c));
  const recomputed = dleqChallenge(basis1, pub1, basis2, out2, t1, t2);
  return reduceScalar(recomputed) === c;
}

/** Serializes a DLEQ proof to a JSON-safe structure (decimal-string scalars). */
function proofToJson(proof: DleqProof): DleqProofJson {
  return {
    challenge: proof.challenge.toString(10),
    response: proof.response.toString(10),
  };
}

function parseScalar(s: string): bigint {
  if (typeof s !== "string" || !/^\d+$/.test(s)) {
    throw new MalformedProofError(`DLEQ scalar is not a decimal integer: ${s}`);
  }
  const v = BigInt(s);
  if (v < 0n || v >= CURVE_ORDER) {
    throw new MalformedProofError("DLEQ scalar out of range");
  }
  return v;
}

/** Parses a JSON DLEQ proof, validating both scalars lie in `[0, n-1]`. */
function proofFromJson(json: DleqProofJson): DleqProof {
  if (
    json === null ||
    typeof json !== "object" ||
    typeof (json as DleqProofJson).challenge !== "string" ||
    typeof (json as DleqProofJson).response !== "string"
  ) {
    throw new MalformedProofError("DLEQ proof is missing required fields");
  }
  return {
    challenge: parseScalar(json.challenge),
    response: parseScalar(json.response),
  };
}

/**
 * Guard rejecting bases that cannot anchor a sound proof (used by callers that
 * accept attacker-influenced bases, e.g. `c1` from a ciphertext).
 */
function assertUsableBasis(basis: ECPoint, label: string): void {
  if (basis.equals(IDENTITY)) {
    throw new CryptoArgumentError(`DLEQ ${label} must not be the identity point`);
  }
}

/**
 * Chaum-Pedersen equality-of-discrete-logs NIZK (Fiat-Shamir).
 *
 * `Dleq.prove(x, basis1, basis2)` attests `log_{basis1}(x·basis1) =
 * log_{basis2}(x·basis2) = x`; `Dleq.verify(pub1, basis1, basis2, out2, proof)`
 * checks it. `proofToJson` / `proofFromJson` (de)serialize the proof.
 */
export const Dleq = {
  prove,
  verify,
  proofToJson,
  proofFromJson,
  assertUsableBasis,
} as const;
