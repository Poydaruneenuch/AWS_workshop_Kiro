/**
 * counting-results/application — use cases, ports (consumed + provided-for-
 * downstream), application errors, and event-envelope glue (Clean Architecture
 * application layer).
 *
 * Pure TypeScript: depends only on this unit's `domain`, the foundation
 * `core/domain` primitives, the shared-kernel port interfaces
 * (`@election/shared-types`), and the pure `@election/crypto` types referenced
 * in port/use-case signatures. No framework / IO imports (ESLint-enforced).
 *
 * Public surface:
 *   - Consumed ports: EncryptedVoteReaderPort, VoteInclusionProofPort,
 *     ElectionConfigQueryPort, TallyResultRepository, KeyShareRepository,
 *     ElectionKeyLifecyclePort
 *   - Provided-for-downstream ports: ElectionKeyProviderPort (vote-crypto),
 *     ResultsQueryPort (public-dashboard) + its TallyResultsQuery implementation
 *   - Use cases: SubmitDecryptionKeyShare, TallyVotes, PublishResults,
 *     VerifyVoteInclusion, GetResults (+ Request/Result/Deps types)
 *   - Application error (ThresholdKeyUnavailableError) + reused domain errors
 *   - Event-envelope mapping helper (toEventEnvelope)
 */

// Ports (consumed + provided-for-downstream contracts) + the public results view.
export type {
  // Consumed ports.
  EncryptedVoteReaderPort,
  EncryptedVoteReaderRecord,
  EncryptedVoteCiphertextView,
  EncryptedVoteProofView,
  ElectionConfigQueryPort,
  CandidateView,
  PollStatusView,
  CountingBallotType,
  VoteInclusionProofPort,
  VoteInclusionProofView,
  TallyResultRepository,
  SaveDecryptedResultsInput,
  KeyShareRepository,
  SaveKeyShareResult,
  ElectionKeyLifecyclePort,
  ThresholdKeyView,
  // Provided-for-downstream ports.
  ElectionKeyProviderPort,
  ElectionPublicKeyView,
  ResultsQueryPort,
  // Shared published-results view.
  PublishedResultsView,
  GovernorResultView,
  DistrictResultView,
  ResultCandidateView,
  ResultsVerificationView,
} from "./ports";

// Use cases.
export {
  SubmitDecryptionKeyShare,
  TallyVotes,
  PublishResults,
  VerifyVoteInclusion,
  GetResults,
} from "./use-cases";
export type {
  SubmitDecryptionKeyShareRequest,
  SubmitDecryptionKeyShareResult,
  SubmitDecryptionKeyShareDeps,
  SubmitKeySharePartial,
  TallyVotesRequest,
  TallyVotesResult,
  TallyVotesDeps,
  PublishResultsRequest,
  PublishResultsResult,
  PublishResultsDeps,
  VerifyVoteInclusionRequest,
  VerifyVoteInclusionResult,
  VerifyVoteInclusionDeps,
  GetResultsRequest,
  GetResultsDeps,
} from "./use-cases";

// Provided-for-downstream ResultsQueryPort implementation.
export { TallyResultsQuery } from "./results-query";

// Application error (threshold key unavailable) + reused domain error surface.
export { ThresholdKeyUnavailableError } from "./errors";
export {
  ClosedPollRequiredError,
  ThresholdNotMetError,
  InvalidDleqProofError,
  ResultsNotPublishedError,
} from "../domain";

// Application glue.
export {
  toEventEnvelope,
  TALLY_SESSION_AGGREGATE_TYPE,
} from "./support/event-envelope";

// Reproducible homomorphic aggregation (shared support).
export {
  aggregateEncryptedVotes,
  GOVERNOR_RACE_REF,
  councilRaceRef,
} from "./support/tally-aggregation";
export type {
  RaceConfig,
  AggregatedTally,
  AggregatedRace,
  AggregatedColumn,
} from "./support/tally-aggregation";
