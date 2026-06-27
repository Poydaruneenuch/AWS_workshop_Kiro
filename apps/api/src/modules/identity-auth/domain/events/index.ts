/**
 * Barrel for identity-auth domain events. Pure TypeScript.
 *
 * Event names follow `[domain].[entity].[action]`:
 *   - voter.identity.verified
 *   - voter.otp.verified
 *   - voter.account.locked
 */
export { VoterIdentityVerifiedEvent } from "./voter-identity-verified.event";
export type {
  VoterIdentityVerifiedPayload,
  VoterIdentityVerifiedEnvelope,
} from "./voter-identity-verified.event";

export { VoterOtpVerifiedEvent } from "./voter-otp-verified.event";
export type { VoterOtpVerifiedPayload, VoterOtpVerifiedEnvelope } from "./voter-otp-verified.event";

export { VoterAccountLockedEvent } from "./voter-account-locked.event";
export type { VoterAccountLockedPayload, VoterAccountLockedEnvelope } from "./voter-account-locked.event";
