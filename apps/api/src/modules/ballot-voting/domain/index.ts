/**
 * ballot-voting/domain — Ballot model (Clean Architecture innermost layer).
 * Pure TypeScript: no framework / IO imports. Reuses foundation primitives
 * (Result, AppError, Entity, AggregateRoot, DomainEvent) — never duplicates them.
 *
 * Public surface:
 *   - BallotSession aggregate (+ BallotSessionStatus machine) and VotingReceipt entity
 *   - BallotSelectionRules (pure) + BallotSelection type (property P-BV1)
 *   - Value objects: CandidateRef, NoVoteOption, TrackingIdentifier; BallotKind enum
 *   - Domain events: voting.ballot.confirmed / voting.receipt.issued (no ballot content)
 *   - Domain errors (semantic AppError subtypes mapped to HTTP at the interface layer)
 */

// Enums / state machines
export { BallotKind, ALL_BALLOT_KINDS, isBallotKind } from "./ballot-kind";
export {
  BallotSessionStatus,
  TERMINAL_BALLOT_SESSION_STATES,
  isTerminalBallotSessionStatus,
} from "./ballot-session-status";

// Aggregate + entity
export { BallotSession } from "./ballot-session";
export type { DraftInput } from "./ballot-session";
export { VotingReceipt } from "./voting-receipt";
export type { VotingReceiptView } from "./voting-receipt";

// Pure domain service + selection type
export {
  BallotSelectionRules,
  GOVERNOR_MAX_PICKS,
  COUNCIL_MIN_SEATS,
  COUNCIL_MAX_SEATS,
} from "./ballot-selection-rules";
export type { BallotSelection } from "./ballot-selection-rules";

// Value objects
export { CandidateRef, NoVoteOption, TrackingIdentifier } from "./value-objects";

// Domain events
export { BallotConfirmedEvent, ReceiptIssuedEvent } from "./events";
export type {
  BallotConfirmedPayload,
  BallotConfirmedEnvelope,
  ReceiptIssuedPayload,
  ReceiptIssuedEnvelope,
} from "./events";

// Domain errors
export { InvalidSelectionError, BallotAlreadyConfirmedError } from "./errors";
