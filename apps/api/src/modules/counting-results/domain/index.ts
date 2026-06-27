/**
 * counting-results/domain — threshold-counting model (Clean Architecture
 * innermost layer). Pure TypeScript: no framework / IO imports. Reuses
 * foundation primitives (Result, AppError, Entity, AggregateRoot, DomainEvent)
 * and the pure `@election/crypto` threshold / ElGamal primitives — never
 * duplicates them.
 *
 * Public surface (consumed by Wave 3 application use cases —
 * SubmitDecryptionKeyShare / TallyVotes / PublishResults / VerifyVoteInclusion /
 * GetResults):
 *   - TallySession aggregate (root of the count) — state machine
 *     READY → COLLECTING_SHARES → DECRYPTED → PUBLISHED; fail-closed
 *     no-decrypt-before-close + threshold guard (P-CR3).
 *   - Entities: TallyResult (governor counts + turnout/no-vote + transcript),
 *     DistrictResult (per-district council counts), KeyShareSubmission
 *     (trustee partials + DLEQ).
 *   - Value objects: Threshold (k-of-n), VoteCount, TrusteeId, VerificationProof.
 *   - State machine helpers: TallySessionState (+ rank / terminal / transition).
 *   - Pure services: HomomorphicTally (per-candidate combine, P-CR2),
 *     ThresholdCombiner (verify DLEQ + combine ≥ k, fail-closed), canDecrypt guard.
 *   - Domain events: counting.votes.tallied, counting.results.published
 *     (payloads carry only { electionId, … } — no identity / totals).
 *   - Domain errors: ClosedPollRequiredError, ThresholdNotMetError,
 *     InvalidDleqProofError, ResultsNotPublishedError (semantic AppError subtypes).
 */

// Aggregate root
export { TallySession } from "./tally-session";
export type {
  TallySessionReadyInput,
  TallySessionRehydrateInput,
  MarkDecryptedInput,
} from "./tally-session";

// State machine
export {
  TallySessionState,
  TERMINAL_TALLY_SESSION_STATES,
  tallySessionStateRank,
  isTerminalTallySessionState,
  canTransitionTallySessionState,
} from "./tally-session-state";

// Entities
export { TallyResult } from "./tally-result";
export type { TallyResultInput } from "./tally-result";
export { DistrictResult } from "./district-result";
export type { DistrictResultInput } from "./district-result";
export { KeyShareSubmission } from "./key-share-submission";
export type { KeyShareSubmissionInput } from "./key-share-submission";

// Value objects
export { Threshold, VoteCount, TrusteeId, VerificationProof } from "./value-objects";
export type { TrusteeProofRecord } from "./value-objects";

// Pure domain services
export { HomomorphicTally, ThresholdCombiner, canDecrypt } from "./services";
export type { EncryptedBallot, RecoverOptions, CanDecryptInput } from "./services";

// Domain events
export { VotesTalliedEvent, ResultsPublishedEvent } from "./events";
export type {
  VotesTalliedPayload,
  VotesTalliedEnvelope,
  ResultsPublishedPayload,
  ResultsPublishedEnvelope,
} from "./events";

// Domain errors
export {
  ClosedPollRequiredError,
  ThresholdNotMetError,
  InvalidDleqProofError,
  ResultsNotPublishedError,
} from "./errors";
