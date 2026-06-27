/**
 * vote-crypto cache infrastructure (`modules/vote-crypto/infrastructure/cache`).
 *
 * Short-TTL (~10 min) Redis cache-aside over an inner `ElectionKeyProviderPort`,
 * backed by the foundation `CacheStore`. Compose at the composition root as
 * `CachingElectionKeyProvider(stub, cache)` and bind to the key-provider's
 * `ELECTION_KEY_PROVIDER` token.
 */
export {
  CachingElectionKeyProvider,
  DEFAULT_ELECTION_KEY_TTL_SECONDS,
  ELECTION_KEY_CACHE_PREFIX,
  type CachingElectionKeyProviderOptions,
} from "./redis-election-key-cache";
export { CACHING_ELECTION_KEY_PROVIDER } from "./cache.tokens";
