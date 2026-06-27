/**
 * Disjunctive (OR) Chaum-Pedersen NIZK for exponential ElGamal.
 *
 * Proves, in zero knowledge, that an ElGamal ciphertext `{c1 = r·G,
 * c2 = r·pk + m·G}` encrypts a value `m` drawn from an allowed set (e.g.
 * `{0, 1}`) — without revealing which. Each branch is a Chaum-Pedersen proof of
 * equality of discrete logs (`log_G(c1) = log_pk(c2 - v·G) = r`); the false
 * branches are simulated and the real branch is completed so the per-branch
 * challenges sum to the Fiat-Shamir challenge (CDS '94 OR-composition).
 *
 * Non-interactive via Fiat-Shamir: the challenge is `SHA-256` over the full
 * transcript (`pk, c1, c2, allowed values, all branch commitments`).
 *
 * The proof carries only the per-branch challenges `e_i` and responses `f_i`;
 * the verifier reconstructs the commitments and checks `Σ e_i == H(transcript)`.
 */
import type { Ciphertext } from "../elgamal";
import { CryptoArgumentError, MalformedProofError } from "../errors";
import {
  CURVE_ORDER,
  hashToScalar,
  mulG,
  pointToBytes,
  reduceScalar,
  randomScalar,
  scalarMul,
  scalarToBytes,
  type ECPoint,
} from "../curve";

const DOMAIN = new TextEncoder().encode(
  "election/chaum-pedersen/disjunctive/v1",
);

/** A disjunctive proof: one challenge `e_i` and response `f_i` per branch. */
export interface DisjunctiveProof {
  /** Per-branch challenges, aligned with `allowed`. */
  readonly challenges: readonly bigint[];
  /** Per-branch responses, aligned with `allowed`. */
  readonly responses: readonly bigint[];
}

/** JSON-safe proof: scalars rendered as decimal strings. */
export interface DisjunctiveProofJson {
  readonly challenges: string[];
  readonly responses: string[];
}

interface Commitment {
  readonly a: ECPoint;
  readonly b: ECPoint;
}

/** Recomputes a branch's commitments from `(value, e, f)` for the statement. */
function branchCommitment(
  pk: ECPoint,
  ct: Ciphertext,
  value: number,
  e: bigint,
  f: bigint,
): Commitment {
  const statement = ct.c2.subtract(mulG(BigInt(value)));
  return {
    a: mulG(f).subtract(scalarMul(ct.c1, e)),
    b: scalarMul(pk, f).subtract(scalarMul(statement, e)),
  };
}

/** Fiat-Shamir challenge over the full transcript. */
function challenge(
  pk: ECPoint,
  ct: Ciphertext,
  allowed: readonly number[],
  commitments: readonly Commitment[],
): bigint {
  const chunks: Uint8Array[] = [
    DOMAIN,
    pointToBytes(pk),
    pointToBytes(ct.c1),
    pointToBytes(ct.c2),
  ];
  for (const v of allowed) {
    chunks.push(scalarToBytes(BigInt(v)));
  }
  for (const c of commitments) {
    chunks.push(pointToBytes(c.a));
    chunks.push(pointToBytes(c.b));
  }
  return hashToScalar(...chunks);
}

function assertAllowed(allowed: readonly number[]): void {
  if (allowed.length === 0) {
    throw new CryptoArgumentError("allowed set must be non-empty");
  }
  for (const v of allowed) {
    if (!Number.isInteger(v) || v < 0) {
      throw new CryptoArgumentError(
        `allowed values must be non-negative integers, got ${v}`,
      );
    }
  }
}

/**
 * Produces a disjunctive proof that `ct` encrypts `m` (with witness randomness
 * `r`), where `m` is claimed to lie in `allowed`. Throws if `m ∉ allowed`.
 *
 * The proof is only sound when `ct` actually encrypts `m` under `r`; a prover
 * that lies about the plaintext produces a proof that fails verification.
 */
export function prove(
  pk: ECPoint,
  ct: Ciphertext,
  m: number,
  r: bigint,
  allowed: readonly number[],
): DisjunctiveProof {
  assertAllowed(allowed);
  const real = allowed.indexOf(m);
  if (real < 0) {
    throw new CryptoArgumentError(
      `claimed plaintext ${m} is not in the allowed set`,
    );
  }

  const n = allowed.length;
  const challenges = new Array<bigint>(n);
  const responses = new Array<bigint>(n);
  const commitments = new Array<Commitment>(n);

  // Simulate every false branch: pick random (e_i, f_i), derive commitments.
  for (let i = 0; i < n; i += 1) {
    if (i === real) {
      continue;
    }
    challenges[i] = randomScalar();
    responses[i] = randomScalar();
    commitments[i] = branchCommitment(
      pk,
      ct,
      allowed[i],
      challenges[i],
      responses[i],
    );
  }

  // Real branch: honest commitment with fresh nonce w.
  const w = randomScalar();
  commitments[real] = { a: mulG(w), b: scalarMul(pk, w) };

  // Bind everything, then complete the real branch so the challenges sum.
  const c = challenge(pk, ct, allowed, commitments);
  let othersSum = 0n;
  for (let i = 0; i < n; i += 1) {
    if (i !== real) {
      othersSum += challenges[i];
    }
  }
  challenges[real] = reduceScalar(c - othersSum);
  responses[real] = reduceScalar(w + challenges[real] * reduceScalar(r));

  return { challenges, responses };
}

/**
 * Verifies a disjunctive proof that `ct` encrypts some value in `allowed` under
 * `pk`. Returns `false` for any structural mismatch or failed relation — never
 * throws on a well-formed-but-invalid proof.
 */
export function verify(
  pk: ECPoint,
  ct: Ciphertext,
  proof: DisjunctiveProof,
  allowed: readonly number[],
): boolean {
  if (allowed.length === 0) {
    return false;
  }
  const n = allowed.length;
  if (proof.challenges.length !== n || proof.responses.length !== n) {
    return false;
  }

  const commitments = new Array<Commitment>(n);
  let sum = 0n;
  for (let i = 0; i < n; i += 1) {
    const e = proof.challenges[i];
    const f = proof.responses[i];
    commitments[i] = branchCommitment(pk, ct, allowed[i], e, f);
    sum += e;
  }

  const c = challenge(pk, ct, allowed, commitments);
  return reduceScalar(sum) === reduceScalar(c);
}

/** Serializes a proof to a JSON-safe structure (decimal-string scalars). */
export function proofToJson(proof: DisjunctiveProof): DisjunctiveProofJson {
  return {
    challenges: proof.challenges.map((e) => e.toString(10)),
    responses: proof.responses.map((f) => f.toString(10)),
  };
}

/** Parses a JSON proof, validating arity and scalar ranges `[0, n-1]`. */
export function proofFromJson(json: DisjunctiveProofJson): DisjunctiveProof {
  if (
    !Array.isArray(json.challenges) ||
    !Array.isArray(json.responses) ||
    json.challenges.length === 0 ||
    json.challenges.length !== json.responses.length
  ) {
    throw new MalformedProofError("Proof has invalid or mismatched arity");
  }
  const parse = (s: string): bigint => {
    if (!/^\d+$/.test(s)) {
      throw new MalformedProofError(`Proof scalar is not a decimal integer: ${s}`);
    }
    const v = BigInt(s);
    if (v < 0n || v >= CURVE_ORDER) {
      throw new MalformedProofError("Proof scalar out of range");
    }
    return v;
  };
  return {
    challenges: json.challenges.map(parse),
    responses: json.responses.map(parse),
  };
}
