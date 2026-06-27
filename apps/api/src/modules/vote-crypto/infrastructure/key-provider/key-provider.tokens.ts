/**
 * Dependency-injection tokens for the vote-crypto key-provider infrastructure
 * (`modules/vote-crypto/infrastructure/key-provider`).
 *
 * The composition root (Wave 6) binds {@link ELECTION_KEY_PROVIDER} to a concrete
 * `ElectionKeyProviderPort` implementation — the dev {@link StubElectionKeyProvider}
 * now (D3-8), wrapped by the `CachingElectionKeyProvider` cache-aside decorator —
 * so the application layer (SubmitEncryptedVote / GetElectionEncryptionKey)
 * depends only on the abstract `ElectionKeyProviderPort`, preserving the Clean
 * Architecture dependency rule.
 *
 * Metadata-free `Symbol.for` tokens keep DI robust under vitest/esbuild, which
 * do not emit the design-time type metadata Nest's class-token DI relies on
 * (mirrors the ballot-voting / election-admin token convention).
 */

/** Token bound to an `ElectionKeyProviderPort` implementation. */
export const ELECTION_KEY_PROVIDER = Symbol.for(
  "election.voteCrypto.electionKeyProvider",
);
