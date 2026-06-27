/**
 * ThresholdCombiner — pure domain service that recovers a plaintext tally from
 * an aggregated ciphertext and a set of trustee partial decryptions, enforcing
 * the threshold + verifiability preconditions (US-013.3 / US-014.3, P-CR1 /
 * P-CR4). It wraps the `@election/crypto` `thresholdDecrypt` and translates its
 * failures into domain {@link AppError}s, returning a `Result` (never throws).
 *
 * Fail-closed guarantees:
 *   - requires at least `k` DISTINCT trustee indices (duplicates rejected) —
 *     else {@link ThresholdNotMetError};
 *   - when `sharePublics` are supplied, every partial's DLEQ proof must verify
 *     against its trustee's published share public point — else
 *     {@link InvalidDleqProofError} (a missing share public also fails closed);
 *   - any underlying crypto failure (sub-threshold combination, out-of-range
 *     discrete log) becomes {@link ThresholdNotMetError} — nothing is recovered.
 *
 * Pure TypeScript — no framework / IO imports.
 */
import {
  thresholdDecrypt,
  verifyPartial,
  MAX_TALLY,
  type Ciphertext,
  type ECPoint,
  type PartialDecryption,
} from "@election/crypto";

import { Result, ok, err } from "../../../../core/domain";
import { AppError } from "../../../../core/domain";

import { InvalidDleqProofError, ThresholdNotMetError } from "../errors";

/** Options for {@link ThresholdCombiner.recover}. */
export interface RecoverOptions {
  /**
   * Published share public points keyed by trustee Shamir index
   * (`sharePublic = s_i·G`). When provided, each partial's DLEQ proof is
   * verified before combination (universal verifiability). When omitted, proof
   * verification is skipped (e.g. proofs already verified upstream).
   */
  readonly sharePublics?: ReadonlyMap<number, ECPoint>;
  /** Upper bound for the bounded discrete-log search. Defaults to `MAX_TALLY`. */
  readonly maxVotes?: number;
}

/** Pure threshold-recovery helper. */
export const ThresholdCombiner = {
  /**
   * Recovers the integer plaintext sum encrypted by `ct` from `>= k` distinct,
   * verifiable trustee partial decryptions. Returns `ok(total)` on success, or a
   * domain error (fail-closed) — see the class doc for the exact failure modes.
   */
  recover(
    ct: Ciphertext,
    partials: readonly PartialDecryption[],
    k: number,
    options: RecoverOptions = {},
  ): Result<number, AppError> {
    // 1) Distinct-index threshold check (reject duplicates + below threshold).
    const indices = partials.map((p) => p.index);
    const distinct = new Set(indices);
    if (distinct.size !== indices.length) {
      return err(
        new ThresholdNotMetError("partial decryptions contain duplicate trustee indices", {
          details: { provided: indices.length, distinct: distinct.size },
        }),
      );
    }
    if (distinct.size < k) {
      return err(
        new ThresholdNotMetError(`ต้องการ partial อย่างน้อย ${k} แต่ได้ ${distinct.size}`, {
          details: { required: k, provided: distinct.size },
        }),
      );
    }

    // 2) Optional verifiable-decryption check (DLEQ per partial).
    if (options.sharePublics !== undefined) {
      for (const partial of partials) {
        const sharePub = options.sharePublics.get(partial.index);
        if (sharePub === undefined) {
          return err(
            new InvalidDleqProofError("ไม่มี share public key สำหรับ trustee index นี้", {
              details: { index: partial.index },
            }),
          );
        }
        if (!verifyPartial(sharePub, ct.c1, partial.partial, partial.proof)) {
          return err(
            new InvalidDleqProofError("DLEQ proof ไม่ผ่านการตรวจสอบ", {
              details: { index: partial.index },
            }),
          );
        }
      }
    }

    // 3) Combine + bounded discrete log. Any crypto failure → fail-closed.
    try {
      const total = thresholdDecrypt(ct, partials, k, options.maxVotes ?? MAX_TALLY);
      return ok(total);
    } catch (cause) {
      return err(
        new ThresholdNotMetError("ไม่สามารถถอดรหัสผลรวมได้ (threshold/discrete-log)", { cause }),
      );
    }
  },
} as const;
