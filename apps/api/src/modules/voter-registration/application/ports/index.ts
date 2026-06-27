/**
 * Barrel for voter-registration application ports. Pure TypeScript — no
 * framework / IO imports.
 *
 * Consumed external ACL ports (canonical contracts owned by the shared kernel,
 * implemented by infrastructure ACL adapters — D3-1; re-exported here so this
 * unit's port surface is complete and discoverable):
 *   - CivilRegistryPort   (ทะเบียนราษฎร์ eligibility lookup)
 *   - CentralPollingPort   (ระบบคูหากลาง double-vote check + notify)
 *
 * Consumed unit-local ports (implemented by infrastructure in Phase 3):
 *   - EligibilityCachePort
 *   - VoterRepository
 *   - RegistrationRepository
 *   - VoteCastRepository
 *   - RegistrationWindowRepository
 *
 * Provided port (implemented inside this application layer by CheckDoubleVote,
 * exported for ballot-voting to consume later):
 *   - DoubleVoteCheckPort
 */

// Consumed external ACL ports (canonical contracts from the shared kernel).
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
} from "@election/shared-types";

// Consumed unit-local ports.
export type { EligibilityCachePort, CachedEligibility } from "./eligibility-cache-port";
export type { VoterRepository, UpsertVoterInput } from "./voter-repository";
export type { RegistrationRepository } from "./registration-repository";
export type {
  VoteCastRepository,
  VoteCastInsertResult,
} from "./vote-cast-repository";
export type { RegistrationWindowRepository } from "./registration-window-repository";

// Provided sync port (implemented by CheckDoubleVote).
export { DoubleVoteDecision } from "./double-vote-check-port";
export type { DoubleVoteCheckPort, DoubleVoteCheckResult } from "./double-vote-check-port";
