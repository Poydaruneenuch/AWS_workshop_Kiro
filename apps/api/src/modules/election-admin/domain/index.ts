/**
 * election-admin/domain — Election & Poll model (Clean Architecture innermost
 * layer). Pure TypeScript: no framework / IO imports. Reuses foundation
 * primitives (Result, AppError, Entity, AggregateRoot, DomainEvent) — never
 * duplicates them.
 *
 * Public surface:
 *   - Election aggregate (+ ElectionStatus machine) and Candidate entity
 *   - PollSchedule aggregate (+ PollScheduleState machine) and PollScheduleSnapshot
 *   - PollWindowPolicy (pure) + PollWindowView  (property P-EA1)
 *   - Value objects: TimeWindow, SeatCount, CandidateRef; BallotType enum
 *   - Domain events: admin.election.configured / admin.poll.opened|closed|paused|extended
 *   - Domain errors (semantic AppError subtypes mapped to HTTP at the interface layer)
 */

// Enums / state machines
export { BallotType } from "./ballot-type";
export { ElectionStatus, TERMINAL_ELECTION_STATES, isTerminalElectionStatus } from "./election-status";
export { PollScheduleState, TERMINAL_POLL_STATES, isTerminalPollState } from "./poll-schedule-state";

// Aggregates + entities
export { Election } from "./election";
export { Candidate } from "./candidate";
export type { CandidateProfile } from "./candidate";
export { PollSchedule } from "./poll-schedule";
export type { PollScheduleSnapshot } from "./poll-schedule";

// Value objects
export { TimeWindow, SeatCount, CandidateRef } from "./value-objects";

// Pure domain service
export { PollWindowPolicy } from "./poll-window-policy";
export type { PollWindowView } from "./poll-window-policy";

// Domain events
export {
  ElectionConfiguredEvent,
  PollOpenedEvent,
  PollClosedEvent,
  PollPausedEvent,
  PollExtendedEvent,
} from "./events";
export type {
  ElectionConfiguredPayload,
  ElectionConfiguredEnvelope,
  PollOpenedPayload,
  PollOpenedEnvelope,
  PollClosedPayload,
  PollClosedEnvelope,
  PollPausedPayload,
  PollPausedEnvelope,
  PollExtendedPayload,
  PollExtendedEnvelope,
} from "./events";

// Domain errors
export {
  InvalidElectionTransitionError,
  InvalidPollTransitionError,
  DuplicateCandidateNumberError,
  IncompleteElectionError,
  ScheduleExtensionError,
} from "./errors";
