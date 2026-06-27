/**
 * Barrel for counting-results application ports. Pure TypeScript — no framework
 * / IO imports.
 *
 * Consumed ports (implemented by infrastructure / upstream units in Wave 4/5):
 *   - EncryptedVoteReaderPort   (vote-crypto — identity-free encrypted votes + root)
 *   - ElectionConfigQueryPort   (election-admin — poll status + candidate ordering)
 *   - VoteInclusionProofPort    (vote-crypto — Merkle inclusion proof, US-015)
 *   - TallyResultRepository     (Prisma — session + results, append-only)
 *   - KeyShareRepository        (Prisma — trustee partials, idempotent)
 *   - ElectionKeyLifecyclePort  (TrustedDealerKeyLifecycle — published key material)
 *
 * Provided-for-downstream ports (counting-results owns / implements):
 *   - ElectionKeyProviderPort   (PROVIDED to vote-crypto — replaces its stub, D3-3)
 *   - ResultsQueryPort          (PROVIDED to public-dashboard — published results)
 */

// Consumed ports.
export type {
  EncryptedVoteReaderPort,
  EncryptedVoteReaderRecord,
  EncryptedVoteCiphertextView,
  EncryptedVoteProofView,
} from "./encrypted-vote-reader-port";
export type {
  ElectionConfigQueryPort,
  CandidateView,
  PollStatusView,
  CountingBallotType,
} from "./election-config-query-port";
export type {
  VoteInclusionProofPort,
  VoteInclusionProofView,
} from "./vote-inclusion-proof-port";
export type {
  TallyResultRepository,
  SaveDecryptedResultsInput,
} from "./tally-result-repository";
export type { KeyShareRepository, SaveKeyShareResult } from "./key-share-repository";
export type {
  ElectionKeyLifecyclePort,
  ThresholdKeyView,
} from "./election-key-lifecycle-port";

// Provided-for-downstream ports.
export type {
  ElectionKeyProviderPort,
  ElectionPublicKeyView,
} from "./election-key-provider-port";
export type { ResultsQueryPort } from "./results-query-port";

// Shared published-results view (returned by the repository + provided ports).
export type {
  PublishedResultsView,
  GovernorResultView,
  DistrictResultView,
  ResultCandidateView,
  ResultsVerificationView,
} from "./results-view";
