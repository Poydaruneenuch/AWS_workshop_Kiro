/**
 * Barrel for identity-auth unit-local application ports.
 *
 * These interfaces are implemented only by the infrastructure layer (Phase 3,
 * Clean Architecture dependency rule). Pure TypeScript — no framework / IO.
 */
export type { OtpStatePort, OtpChallengeState, OtpConsumeResult } from "./otp-state-port";
export type { LockoutStatePort, LockoutSnapshot } from "./lockout-state-port";
export type { SessionIssuerPort, IssueSessionRequest, IssuedSession } from "./session-issuer-port";
