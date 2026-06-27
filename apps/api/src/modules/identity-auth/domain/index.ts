/**
 * identity-auth/domain — Authentication model (Clean Architecture innermost
 * layer). Pure TypeScript: no framework / IO imports. Reuses foundation
 * primitives (Result, AppError, Role, AggregateRoot, DomainEvent) — never
 * duplicates them.
 *
 * Public surface:
 *   - AuthSession aggregate + AuthSessionState machine
 *   - Value objects: Subject, OtpChallengeRef, AttemptCount, LockState
 *   - LockoutPolicy (pure) + LockoutState / LockoutDecision
 *   - Domain events: voter.identity.verified / voter.otp.verified / voter.account.locked
 */

// Aggregate + state machine
export { AuthSession } from "./auth-session";
export { AuthSessionState, TERMINAL_AUTH_STATES, isTerminalAuthState } from "./auth-session-state";

// Value objects
export { Subject, OtpChallengeRef, AttemptCount, LockState } from "./value-objects";

// Lockout policy (pure domain service)
export {
  LockoutPolicy,
  LOCKOUT_THRESHOLD,
  LOCKOUT_DURATION_MS,
} from "./lockout-policy";
export type { LockoutState, LockoutDecision } from "./lockout-policy";

// Domain events
export {
  VoterIdentityVerifiedEvent,
  VoterOtpVerifiedEvent,
  VoterAccountLockedEvent,
} from "./events";
export type {
  VoterIdentityVerifiedPayload,
  VoterIdentityVerifiedEnvelope,
  VoterOtpVerifiedPayload,
  VoterOtpVerifiedEnvelope,
  VoterAccountLockedPayload,
  VoterAccountLockedEnvelope,
} from "./events";

// Domain errors (semantic AppError subtypes mapped to HTTP at the interface layer)
export { InvalidAuthTransitionError, AccountLockedError, InvalidOtpError } from "./errors";
