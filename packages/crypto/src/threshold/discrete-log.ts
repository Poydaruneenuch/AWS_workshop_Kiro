/**
 * Bounded discrete-log recovery via **baby-step giant-step (BSGS)**.
 *
 * Given a group element `M = m·G` with `0 <= m <= max`, recovers `m` in
 * `O(√max)` group operations and `O(√max)` memory — versus the `O(max)` linear
 * scan used by the small-vote `decrypt` in the ElGamal module. This matters at
 * tally time, where per-candidate homomorphic totals can reach the millions
 * (4–5M voters): a linear scan is infeasible, BSGS is comfortable.
 *
 * Pure computation over curve points — no IO.
 */
import { DiscreteLogError } from "../errors";
import { G, IDENTITY, mulG, scalarMul, type ECPoint } from "../curve";

/**
 * Default upper bound for tally discrete-log recovery: 5,000,000 — covers the
 * 4–5M eligible-voter scale of a single BKK-wide position. Override per call
 * when a tighter or looser bound is known.
 */
export const MAX_TALLY = 5_000_000;

/**
 * Hashtable key for a curve point. `@noble`'s `toHex` rejects the identity
 * (point at infinity), so it gets a dedicated sentinel — the identity is the
 * `m = 0` baby step and must be representable.
 */
function pointKey(p: ECPoint): string {
  return p.equals(IDENTITY) ? "00" : p.toHex(true);
}

/**
 * Recovers `m` such that `m·G == M` with `0 <= m <= max`, using baby-step
 * giant-step. Throws {@link DiscreteLogError} if no such `m` exists in range
 * (wrong key, malformed/ tampered ciphertext, or a total exceeding `max`).
 *
 * @param M   - The group element `m·G` to take the discrete log of.
 * @param max - Inclusive upper bound on the plaintext (must be a non-negative
 *              integer). The search covers `0..max`.
 */
export function discreteLog(M: ECPoint, max: number): number {
  if (!Number.isInteger(max) || max < 0) {
    throw new DiscreteLogError(
      `discrete-log bound must be a non-negative integer, got ${max}`,
    );
  }

  // m = 0 short-circuit (M is the identity / point at infinity).
  if (M.equals(IDENTITY)) {
    return 0;
  }

  // Baby step size b = ceil(sqrt(max + 1)).
  const b = Math.max(1, Math.ceil(Math.sqrt(max + 1)));

  // Baby steps: table { hex(j·G) -> j } for j in 0..b-1.
  const baby = new Map<string, number>();
  let bg: ECPoint = IDENTITY; // 0·G
  for (let j = 0; j < b; j += 1) {
    baby.set(pointKey(bg), j);
    bg = bg.add(G);
  }

  // Giant steps: stride = b·G. For i = 0,1,...: γ = M - i·(b·G); if γ == j·G
  // (in the baby table) then m = i·b + j.
  const stride = mulG(BigInt(b));
  let gamma: ECPoint = M;
  for (let i = 0; i * b <= max; i += 1) {
    const hit = baby.get(pointKey(gamma));
    if (hit !== undefined) {
      const m = i * b + hit;
      if (m <= max) {
        return m;
      }
    }
    gamma = gamma.subtract(stride);
  }

  throw new DiscreteLogError(
    `No discrete log in range 0..${max} matches the group element`,
  );
}

/** Convenience: `m·G` for a non-negative integer `m` (mirrors encryption lift). */
export function liftToPoint(m: number): ECPoint {
  return scalarMul(G, BigInt(m));
}
