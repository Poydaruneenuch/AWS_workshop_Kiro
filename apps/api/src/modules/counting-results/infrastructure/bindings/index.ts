/**
 * counting-results cross-unit consumer bindings
 * (`modules/counting-results/infrastructure/bindings`).
 *
 * Each binding implements one of counting-results' CONSUMED application ports by
 * delegating to an upstream unit's provided port / use case (Wave 5):
 *   - VoteCryptoEncryptedVoteReaderBinding → EncryptedVoteReaderPort (vote-crypto)
 *   - VoteCryptoInclusionProofBinding      → VoteInclusionProofPort  (vote-crypto)
 *   - ElectionAdminConfigQueryBinding      → ElectionConfigQueryPort (election-admin)
 *
 * Wire at the composition root (Phase 6) via the binding tokens, aliasing the
 * application-layer port tokens to them (`useExisting`) so the use cases keep
 * depending only on the abstract ports.
 */
export { VoteCryptoEncryptedVoteReaderBinding } from "./vote-crypto-encrypted-vote-reader.binding";
export {
  VoteCryptoInclusionProofBinding,
  type InclusionProofInvoker,
} from "./vote-crypto-inclusion-proof.binding";
export { ElectionAdminConfigQueryBinding } from "./election-admin-config-query.binding";
export {
  ENCRYPTED_VOTE_READER_BINDING,
  VOTE_INCLUSION_PROOF_BINDING,
  ELECTION_CONFIG_QUERY_BINDING,
} from "./bindings.tokens";
