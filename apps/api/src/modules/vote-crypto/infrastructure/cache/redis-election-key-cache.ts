/**
 * CachingElectionKeyProvider — a cache-aside decorator over an inner
 * {@link ElectionKeyProviderPort}, backed by the foundation {@link CacheStore}
 * (Redis). It caches published election public keys under
 * `vc:election-key:{electionId}` with a short (~10 min) TTL so the hot
 * `GetElectionEncryptionKey` (US-011) and verify-before-append (P-VC4) paths do
 * not re-derive / re-fetch the key on every request.
 *
 * Because it *implements* `ElectionKeyProviderPort` by *wrapping* another one,
 * the composition root can transparently compose
 * `CachingElectionKeyProvider(stub, cache)` and bind it to the same token the
 * application layer already depends on — no application change.
 *
 * SAFETY: caches only the PUBLIC key view (no secret material ever passes
 * through this port). A `null` (no key available yet) is NOT cached, so a key
 * becomes visible as soon as it is published. Backed by the foundation
 * `CacheStore` (JSON encode/decode + `DependencyUnavailableError` mapping
 * inherited) rather than a raw Redis client (mirrors RedisBallotDraftStore).
 *
 * Outbound adapter — framework / IO is allowed here; the application layer
 * depends only on the {@link ElectionKeyProviderPort} interface.
 */
import type { CacheStore } from "@election/shared-types";

import type {
  ElectionKeyProviderPort,
  ElectionPublicKeyView,
} from "../../application";

/** Default election-key cache TTL in seconds (~10 minutes). */
export const DEFAULT_ELECTION_KEY_TTL_SECONDS = 600;

/** Redis key prefix for cached election public keys. */
export const ELECTION_KEY_CACHE_PREFIX = "vc:election-key:";

/** Construction options for {@link CachingElectionKeyProvider}. */
export interface CachingElectionKeyProviderOptions {
  /** TTL applied to cached keys, in seconds (default 600 = 10 min). */
  readonly ttlSeconds?: number;
  /** Key prefix (default `vc:election-key:`). */
  readonly keyPrefix?: string;
}

export class CachingElectionKeyProvider implements ElectionKeyProviderPort {
  private readonly ttlSeconds: number;
  private readonly keyPrefix: string;

  constructor(
    private readonly inner: ElectionKeyProviderPort,
    private readonly cache: CacheStore,
    options: CachingElectionKeyProviderOptions = {},
  ) {
    this.ttlSeconds = options.ttlSeconds ?? DEFAULT_ELECTION_KEY_TTL_SECONDS;
    this.keyPrefix = options.keyPrefix ?? ELECTION_KEY_CACHE_PREFIX;
  }

  /**
   * {@inheritDoc ElectionKeyProviderPort.getElectionPublicKey}
   *
   * Cache-aside: return the cached view on a hit (without delegating); on a miss
   * delegate to the inner provider and, when it yields a key, store it under the
   * TTL before returning. A `null` result is not cached.
   */
  async getElectionPublicKey(
    electionId: string,
  ): Promise<ElectionPublicKeyView | null> {
    const key = this.keyOf(electionId);

    const cached = await this.cache.get<ElectionPublicKeyView>(key);
    if (cached !== null && this.isValidView(cached)) {
      return cached;
    }

    const fresh = await this.inner.getElectionPublicKey(electionId);
    if (fresh === null) {
      return null;
    }

    await this.cache.set<ElectionPublicKeyView>(key, fresh, {
      ttlSeconds: this.ttlSeconds,
    });
    return fresh;
  }

  /** Builds the namespaced Redis key for an election's public key. */
  private keyOf(electionId: string): string {
    return `${this.keyPrefix}${electionId}`;
  }

  /**
   * Validates a cached value still matches the published-key shape, tolerating a
   * value written by an older / foreign writer: an unparseable entry is treated
   * as a miss so the caller falls back to the inner provider.
   */
  private isValidView(value: unknown): value is ElectionPublicKeyView {
    if (typeof value !== "object" || value === null) {
      return false;
    }
    const view = value as Record<string, unknown>;
    return (
      typeof view.electionId === "string" &&
      typeof view.publicKeyHex === "string" &&
      typeof view.scheme === "string" &&
      typeof view.curve === "string"
    );
  }
}
