/**
 * Barrel for identity-auth application use cases. Pure TypeScript — no
 * framework / IO imports. Use cases orchestrate the flow via ports + domain.
 */
export { StartIdentityVerification } from "./start-identity-verification";
export type {
  StartIdentityVerificationRequest,
  StartIdentityVerificationResult,
  StartIdentityVerificationDeps,
} from "./start-identity-verification";

export { RequestOtp } from "./request-otp";
export type { RequestOtpRequest, RequestOtpResult, RequestOtpDeps } from "./request-otp";

export { VerifyOtp } from "./verify-otp";
export type { VerifyOtpRequest, VerifyOtpOutcome, VerifyOtpDeps } from "./verify-otp";
