/**
 * EligibilityCachePort — unit-local application port for caching the *non-PII*
 * outcome of an eligibility check (US-001, D3-2 / PDPA).
 *
 * Backed in production by Redis with a short TTL (~10 min, data-model.md —
 * `vr:eligibility:{nationalIdHash}`); the application layer programs against
 * this interface only — the adapter lives in infrastructure (Phase 3). Keys are
 * the salted `nationalIdHash` (never the raw national id); values carry only the
 * eligibility decision (eligible + districtCode, or the ineligibility reasons) —
 * never PII.
 *
 * Pure TypeScript — no framework / IO imports.
 */

import type { IneligibilityReason } from "../../domain";

/**
 * The cached, non-PII result of an eligibility evaluation. Mirrors the response
 * surface of `POST /voter/eligibility/check` (api-spec.md) without any
 * personally identifiable data.
 */
export type CachedEligibility =
  | {
      /** The person is eligible to vote. */
      readonly eligible: true;
      /** Opaque voter id (upserted) — a system identifier, not PII. */
      readonly voterId: string;
      /** District the eligible voter is registered in (`BKK-NN`). */
      readonly districtCode: string;
    }
  | {
      /** The person is not eligible to vote. */
      readonly eligible: false;
      /** Stable reasons for ineligibility (non-PII). */
      readonly reasons: readonly IneligibilityReason[];
    };

/** Short-TTL cache of non-PII eligibility results, keyed by `nationalIdHash`. */
export interface EligibilityCachePort {
  /**
   * Reads the cached eligibility result for `nationalIdHash`, or `null` when
   * absent / expired.
   */
  get(nationalIdHash: string): Promise<CachedEligibility | null>;

  /**
   * Stores the non-PII eligibility result for `nationalIdHash`. Adapters apply
   * the configured short TTL.
   */
  set(nationalIdHash: string, value: CachedEligibility): Promise<void>;
}
