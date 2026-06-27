/**
 * Dependency-injection tokens for the counting-results cross-unit consumer
 * bindings (`modules/counting-results/infrastructure/bindings`).
 *
 * Each binding implements one of counting-results' CONSUMED application ports by
 * delegating to an upstream unit's provided port / use case:
 *   - {@link ENCRYPTED_VOTE_READER_BINDING} → VoteCryptoEncryptedVoteReaderBinding
 *     (counting-results `EncryptedVoteReaderPort`, wraps vote-crypto's
 *     `ENCRYPTED_VOTE_READER`).
 *   - {@link VOTE_INCLUSION_PROOF_BINDING}  → VoteCryptoInclusionProofBinding
 *     (counting-results `VoteInclusionProofPort`, wraps vote-crypto's
 *     `GetInclusionProof` use case).
 *   - {@link ELECTION_CONFIG_QUERY_BINDING} → ElectionAdminConfigQueryBinding
 *     (counting-results `ElectionConfigQueryPort`, wraps election-admin's
 *     `ELECTION_CONFIG_QUERY`).
 *
 * The composition root (Phase 6) binds these symbols and aliases the
 * application-layer port tokens to them, so counting-results' use cases keep
 * depending only on the abstract ports (Clean Architecture dependency rule).
 *
 * Metadata-free `Symbol.for` tokens keep DI robust under vitest/esbuild, which
 * do not emit the design-time type metadata Nest's class-token DI relies on
 * (mirrors the persistence / key-lifecycle token convention in this unit).
 */

/** Token bound to the counting-results `EncryptedVoteReaderPort` binding. */
export const ENCRYPTED_VOTE_READER_BINDING = Symbol.for(
  "election.countingResults.encryptedVoteReaderBinding",
);

/** Token bound to the counting-results `VoteInclusionProofPort` binding. */
export const VOTE_INCLUSION_PROOF_BINDING = Symbol.for(
  "election.countingResults.voteInclusionProofBinding",
);

/** Token bound to the counting-results `ElectionConfigQueryPort` binding. */
export const ELECTION_CONFIG_QUERY_BINDING = Symbol.for(
  "election.countingResults.electionConfigQueryBinding",
);
