/**
 * Verifiable threshold partial decryption + Lagrange combination.
 *
 * Each trustee holds a Shamir share `s_i` of the ElGamal secret `sk`. Given a
 * ciphertext `{ c1, c2 }`, the trustee publishes a **partial decryption**
 * `d_i = s_i·c1` together with a DLEQ proof that `log_G(s_i·G) =
 * log_{c1}(d_i)` — i.e. the partial was computed with the same share that backs
 * the trustee's published share public key. Anyone can verify it without
 * learning `s_i` (universal verifiability).
 *
 * Combining `>= k` partials by their Lagrange coefficients at `x = 0` yields
 * `M = sk·c1`, and the lifted plaintext is `c2 - M = m·G`. Recovering `m` then
 * reduces to a bounded discrete log (baby-step giant-step at tally scale).
 *
 * Pure functions over `bigint` / curve points — no IO.
 */
import type { Ciphertext } from "../elgamal";
import { Dleq, type DleqProof } from "../proof";
import { ThresholdError } from "../errors";
import { G, IDENTITY, scalarMul, type ECPoint } from "../curve";
import { type Share, lagrangeCoefficient, sharePublic } from "./shamir";
import { discreteLog, MAX_TALLY } from "./discrete-log";

/** A trustee's verifiable partial decryption of a ciphertext's `c1`. */
export interface PartialDecryption {
  /** The contributing share's index (its Shamir `x` coordinate). */
  readonly index: number;
  /** The partial decryption `partial = s_index·c1`. */
  readonly partial: ECPoint;
  /** DLEQ proof that `partial` was formed with the share's secret. */
  readonly proof: DleqProof;
}

/** A partial decryption stripped of its proof — the input to combination. */
export interface PartialShare {
  readonly index: number;
  readonly partial: ECPoint;
}

/**
 * Computes a trustee's partial decryption `partial = share.value·c1` and a DLEQ
 * proof attesting `log_G(share.value·G) = log_{c1}(partial)`. The proof binds
 * the share's public point, `c1`, and `partial` via Fiat-Shamir (SHA-256).
 */
export function partialDecrypt(share: Share, c1: ECPoint): PartialDecryption {
  Dleq.assertUsableBasis(c1, "c1");
  // basis1 = G (so pub1 = share.value·G is the published share public point),
  // basis2 = c1 (so out2 = share.value·c1 is the partial decryption).
  const proof = Dleq.prove(share.value, G, c1);
  return {
    index: share.index,
    partial: scalarMul(c1, share.value),
    proof,
  };
}

/**
 * Verifies a partial decryption's DLEQ proof against the trustee's published
 * share public point `sharePub = share.value·G` and the ciphertext's `c1`.
 * Returns `false` for any mismatch — never throws on a well-formed proof.
 */
export function verifyPartial(
  sharePub: ECPoint,
  c1: ECPoint,
  partial: ECPoint,
  proof: DleqProof,
): boolean {
  // pub1 = sharePub (= x·G), basis1 = G, basis2 = c1, out2 = partial (= x·c1).
  return Dleq.verify(sharePub, G, c1, partial, proof);
}

/**
 * Lagrange-combines `>= k` partial decryptions into `M = sk·c1`. Requires at
 * least `k` **distinct** trustee indices; throws {@link ThresholdError}
 * otherwise (fail-closed — never reconstructs below threshold). Duplicate
 * indices are rejected.
 *
 * The plaintext group element is then `ct.c2 - M = m·G` (see
 * {@link thresholdDecrypt}).
 */
export function combinePartials(
  ct: Ciphertext,
  partials: readonly PartialShare[],
  k: number,
): ECPoint {
  void ct; // M depends only on c1·shares; ct retained for API symmetry/clarity.
  const indices = partials.map((p) => p.index);
  const distinct = new Set(indices);
  if (distinct.size !== indices.length) {
    throw new ThresholdError("duplicate trustee index among partial decryptions");
  }
  if (distinct.size < k) {
    throw new ThresholdError(
      `need at least ${k} distinct partial decryptions, got ${distinct.size}`,
    );
  }

  let M: ECPoint = IDENTITY;
  for (const { index, partial } of partials) {
    const lambda = lagrangeCoefficient(indices, index);
    M = M.add(scalarMul(partial, lambda));
  }
  return M;
}

/**
 * Full threshold decryption: combines `>= k` partial decryptions to obtain
 * `M = sk·c1`, computes the lifted plaintext `c2 - M = m·G`, and recovers the
 * integer `m` by bounded discrete log (baby-step giant-step, suitable for
 * tally-scale totals).
 *
 * @throws {@link ThresholdError}   when fewer than `k` distinct partials given.
 * @throws {@link DiscreteLogError} when the plaintext is not in `0..maxVotes`.
 */
export function thresholdDecrypt(
  ct: Ciphertext,
  partials: readonly PartialShare[],
  k: number,
  maxVotes: number = MAX_TALLY,
): number {
  const M = combinePartials(ct, partials, k);
  const plaintextPoint = ct.c2.subtract(M);
  return discreteLog(plaintextPoint, maxVotes);
}

/**
 * Convenience helper: produces a verified partial decryption and asserts its
 * own DLEQ proof verifies (defence-in-depth for trusted-dealer flows). Mostly
 * useful in tests and contract checks.
 */
export function partialDecryptChecked(
  share: Share,
  c1: ECPoint,
): PartialDecryption {
  const result = partialDecrypt(share, c1);
  const ok = verifyPartial(sharePublic(share), c1, result.partial, result.proof);
  if (!ok) {
    throw new ThresholdError("internal: freshly produced partial failed self-verification");
  }
  return result;
}
