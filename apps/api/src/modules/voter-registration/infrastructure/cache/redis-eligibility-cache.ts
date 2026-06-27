/**
 * RedisEligibilityCache — infrastructure adapter implementing
 * {@link EligibilityCachePort} (US-001, decision D3-2 / PDPA).
 *
 * Caches only the **non-PII** outcome of an eligibility check (the
 * {@link CachedEligibility} discriminated union — `voterId` (opaque) +
 * `districtCode`, or the ineligibility `reasons`) under a short TTL (~10 min),
 * keyed by the salted `nationalIdHash`. The raw national id is never used as a
 * key and no PII is ever stored — `voterId` is an opaque system identifier, not
 * personal data (data-model.md → `vr:eligibility:{nationalIdHash}`).
 *
 * Backed by the foundation {@link CacheStore} (Redis) rather than a raw ioredis
 * client, so JSON encoding/decoding and the `DependencyUnavailableError`
 * mapping are inherited — and the adapter stays decoupled from the concrete
 * Redis client.
 *
 * Outbound adapter — framework / IO is allowed here; the application layer
 * depends only on the {@link EligibilityCachePort} interface.
 */
import type { CacheStore } from "@election/shared-types";

import type { IneligibilityReason } from "../../domain";
import type {
  CachedEligibility,
  EligibilityCachePort,
} from "../../application/ports";

/** Default eligibility cache TTL in seconds (~10 minutes, D3-2). */
export const DEFAULT_ELIGIBILITY_TTL_SECONDS = 600;

/** Redis key prefix for cached eligibility results (data-model.md). */
export const ELIGIBILITY_KEY_PREFIX = "vr:eligibility:";

/** Construction options for {@link RedisEligibilityCache}. */
export interface RedisEligibilityCacheOptions {
  /** TTL applied to cached entries, in seconds (default 600 = 10 min). */
  readonly ttlSeconds?: number;
  /** Key prefix (default `vr:eligibility:`). */
  readonly keyPrefix?: string;
}

/**
 * The exact non-PII shape persisted in Redis. Structurally identical to
 * {@link CachedEligibility} — declared explicitly to document that *only* these
 * fields ever leave the process (no national id, no name, no PII).
 */
type StoredEligibility =
  | { readonly eligible: true; readonly voterId: string; readonly districtCode: string }
  | { readonly eligible: false; readonly reasons: readonly string[] };

export class RedisEligibilityCache implements EligibilityCachePort {
  private readonly ttlSeconds: number;
  private readonly keyPrefix: string;

  constructor(
    private readonly cache: CacheStore,
    options: RedisEligibilityCacheOptions = {},
  ) {
    this.ttlSeconds = options.ttlSeconds ?? DEFAULT_ELIGIBILITY_TTL_SECONDS;
    this.keyPrefix = options.keyPrefix ?? ELIGIBILITY_KEY_PREFIX;
  }

  /** {@inheritDoc EligibilityCachePort.get} */
  async get(nationalIdHash: string): Promise<CachedEligibility | null> {
    const stored = await this.cache.get<StoredEligibility>(this.keyOf(nationalIdHash));
    if (stored === null) {
      return null;
    }
    return this.fromStored(stored);
  }

  /** {@inheritDoc EligibilityCachePort.set} */
  async set(nationalIdHash: string, value: CachedEligibility): Promise<void> {
    // Re-project to the minimal non-PII shape so nothing extra is ever written.
    await this.cache.set<StoredEligibility>(
      this.keyOf(nationalIdHash),
      this.toStored(value),
      { ttlSeconds: this.ttlSeconds },
    );
  }

  /** Builds the namespaced Redis key for a national-id hash. */
  private keyOf(nationalIdHash: string): string {
    return `${this.keyPrefix}${nationalIdHash}`;
  }

  /** Projects the port value down to the minimal stored (non-PII) shape. */
  private toStored(value: CachedEligibility): StoredEligibility {
    if (value.eligible) {
      return { eligible: true, voterId: value.voterId, districtCode: value.districtCode };
    }
    return { eligible: false, reasons: [...value.reasons] };
  }

  /** Reconstructs the port value from the stored shape, tolerating bad data. */
  private fromStored(stored: StoredEligibility): CachedEligibility | null {
    if (stored.eligible === true) {
      if (typeof stored.districtCode !== "string" || typeof stored.voterId !== "string") {
        return null;
      }
      return { eligible: true, voterId: stored.voterId, districtCode: stored.districtCode };
    }
    if (stored.eligible === false && Array.isArray(stored.reasons)) {
      return {
        eligible: false,
        reasons: stored.reasons as readonly IneligibilityReason[],
      };
    }
    return null;
  }
}
