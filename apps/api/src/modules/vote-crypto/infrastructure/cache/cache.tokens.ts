/**
 * Dependency-injection tokens for the vote-crypto cache infrastructure
 * (`modules/vote-crypto/infrastructure/cache`).
 *
 * The composition root (Wave 6) wraps the underlying `ElectionKeyProviderPort`
 * (the dev stub) with {@link CachingElectionKeyProvider} and binds the result to
 * the key-provider's `ELECTION_KEY_PROVIDER` token, so the application layer
 * transparently benefits from the short-TTL cache-aside without depending on
 * the concrete Redis adapter — preserving the Clean Architecture dependency
 * rule.
 *
 * Metadata-free `Symbol.for` tokens keep DI robust under vitest/esbuild, which
 * do not emit the design-time type metadata Nest's class-token DI relies on
 * (mirrors the ballot-voting / election-admin token convention).
 */

/**
 * Token bound to the cache-aside `ElectionKeyProviderPort`
 * ({@link CachingElectionKeyProvider}) when wired as a distinct provider.
 */
export const CACHING_ELECTION_KEY_PROVIDER = Symbol.for(
  "election.voteCrypto.cachingElectionKeyProvider",
);
