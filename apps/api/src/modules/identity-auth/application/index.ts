/**
 * identity-auth/application — use cases + unit-local ports (Clean Architecture
 * application layer).
 *
 * Pure TypeScript: depends only on the identity-auth `domain`, the foundation
 * `core/domain` primitives, and the shared-kernel port interfaces
 * (`@election/shared-types`). No framework / IO imports (ESLint-enforced).
 *
 * Public surface:
 *   - Unit-local ports: OtpStatePort, LockoutStatePort, SessionIssuerPort
 *   - Use cases: StartIdentityVerification, RequestOtp, VerifyOtp
 *   - Event-envelope mapping helper (toEventEnvelope)
 */

// Unit-local ports (implemented by infrastructure in Phase 3).
export type {
  OtpStatePort,
  OtpChallengeState,
  OtpConsumeResult,
  LockoutStatePort,
  LockoutSnapshot,
  SessionIssuerPort,
  IssueSessionRequest,
  IssuedSession,
} from "./ports";

// Use cases.
export {
  StartIdentityVerification,
  RequestOtp,
  VerifyOtp,
} from "./use-cases";
export type {
  StartIdentityVerificationRequest,
  StartIdentityVerificationResult,
  StartIdentityVerificationDeps,
  RequestOtpRequest,
  RequestOtpResult,
  RequestOtpDeps,
  VerifyOtpRequest,
  VerifyOtpOutcome,
  VerifyOtpDeps,
} from "./use-cases";

// Event-envelope mapping (application glue for the EventBus / outbox).
export { toEventEnvelope, AUTH_SESSION_AGGREGATE_TYPE } from "./support/event-envelope";
