/**
 * voter-registration/domain — Eligibility, Registration & VoteCast model (Clean
 * Architecture innermost layer). Pure TypeScript: no framework / IO imports.
 * Reuses foundation primitives (Result, AppError, Role, Entity, AggregateRoot,
 * DomainEvent) and the shared kernel — never duplicates them.
 *
 * Public surface:
 *   - VoteCastStatus aggregate (+ VoteCastState machine, VoteChannel)
 *   - ReconciliationPolicy (pure)                         (P-VR1 / P-VR2)
 *   - OnlineRegistration aggregate (+ RegistrationStatus)
 *   - EligibilityRules (pure)
 *   - Value objects: NationalId, DistrictCode, RegistrationWindow  (P-VR3)
 *   - Domain events: registration.voter.registered-online / registration.vote.cast-recorded
 *   - Domain errors (semantic AppError subtypes mapped to HTTP at the interface layer)
 */

// Enums / state machines
export { VoteChannel, ALL_VOTE_CHANNELS, isVoteChannel } from "./vote-channel";
export {
  VoteCastState,
  TERMINAL_VOTE_CAST_STATES,
  RECORDED_VOTE_CAST_STATES,
  isTerminalVoteCastState,
  isRecordedVoteCastState,
} from "./vote-cast-state";
export { RegistrationStatus } from "./registration-status";

// Aggregates
export { VoteCastStatus } from "./vote-cast-status";
export { OnlineRegistration } from "./online-registration";

// Pure domain services
export { ReconciliationPolicy } from "./reconciliation-policy";
export type { ReconcilableCast, BoothRecord, ReconciliationOutcome } from "./reconciliation-policy";
export { EligibilityRules, MINIMUM_VOTING_AGE } from "./eligibility-rules";
export type { EligibilityFacts, EligibilityDecision, IneligibilityReason } from "./eligibility-rules";

// Value objects
export { NationalId, DistrictCode, RegistrationWindow } from "./value-objects";
export { NATIONAL_ID_PATTERN } from "./value-objects/national-id";

// Domain events
export { VoterRegisteredOnlineEvent, VoteCastRecordedEvent } from "./events";
export type {
  VoterRegisteredOnlinePayload,
  VoterRegisteredOnlineEnvelope,
  VoteCastRecordedPayload,
  VoteCastRecordedEnvelope,
} from "./events";

// Domain errors
export {
  RegistrationClosedError,
  AlreadyRegisteredError,
  NotEligibleError,
  InvalidVoteCastTransitionError,
} from "./errors";
