/**
 * voter-registration/application — use cases, unit-local ports, the provided
 * double-vote-check port, and event-envelope glue (Clean Architecture
 * application layer).
 *
 * Pure TypeScript: depends only on the voter-registration `domain`, the
 * foundation `core/domain` primitives, and the shared-kernel port interfaces
 * (`@election/shared-types`). No framework / IO imports (ESLint-enforced).
 *
 * Public surface:
 *   - Consumed external ACL ports: CivilRegistryPort, CentralPollingPort
 *     (canonical shared-kernel contracts, re-exported for discoverability)
 *   - Consumed unit-local ports: EligibilityCachePort, VoterRepository,
 *     RegistrationRepository, VoteCastRepository, RegistrationWindowRepository
 *   - Provided port + impl: DoubleVoteCheckPort / CheckDoubleVote
 *   - Use cases: CheckEligibility, RegisterOnlineVoting, MarkVoteCast,
 *     ReconcilePendingVotes
 *   - Event-envelope mapping helper (toEventEnvelope)
 */

// Ports (consumed external ACL + unit-local + provided contract).
export { DoubleVoteDecision } from "./ports";
export type {
  CivilRegistryPort,
  CivilRegistryCheckEligibilityRequest,
  CivilRegistryEligibilityResult,
  CivilRegistryEligibilityFacts,
  CivilRegistryIneligibilityReason,
  CentralPollingPort,
  CentralPollingChannel,
  CentralPollingCheckResult,
  CentralPollingMarkResult,
  CentralPollingUnavailableReason,
  EligibilityCachePort,
  CachedEligibility,
  VoterRepository,
  UpsertVoterInput,
  RegistrationRepository,
  VoteCastRepository,
  VoteCastInsertResult,
  RegistrationWindowRepository,
  DoubleVoteCheckPort,
  DoubleVoteCheckResult,
} from "./ports";

// Use cases (+ the provided port's implementation, CheckDoubleVote).
export {
  CheckEligibility,
  RegisterOnlineVoting,
  CheckDoubleVote,
  MarkVoteCast,
  ReconcilePendingVotes,
} from "./use-cases";
export type {
  CheckEligibilityRequest,
  CheckEligibilityResult,
  CheckEligibilityDeps,
  RegisterOnlineVotingRequest,
  RegisterOnlineVotingResult,
  RegisterOnlineVotingDeps,
  MarkVoteCastRequest,
  MarkVoteCastResult,
  MarkVoteCastDeps,
  ReconcilePendingVotesRequest,
  ReconcilePendingVotesResult,
  ReconcilePendingVotesDeps,
} from "./use-cases";
export type { CheckDoubleVoteDeps } from "./use-cases";

// Event-envelope mapping (application glue for the EventBus / outbox).
export {
  toEventEnvelope,
  ONLINE_REGISTRATION_AGGREGATE_TYPE,
  VOTE_CAST_STATUS_AGGREGATE_TYPE,
} from "./support/event-envelope";
