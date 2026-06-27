/**
 * External-system ACL port interfaces — the stable contracts domain units
 * program against for the three external integrations (integration.md).
 * Implemented only by infrastructure-layer Anti-Corruption Layer adapters.
 * Pure TS — outcomes are self-contained discriminated unions (no `Result`).
 */

export type {
  CivilRegistryPort,
  CivilRegistryCheckEligibilityRequest,
  CivilRegistryEligibilityResult,
  CivilRegistryEligibilityFacts,
  CivilRegistryIneligibilityReason,
} from "./civil-registry-port";

export type {
  DigitalIdPort,
  DigitalIdVerifyIdentityRequest,
  DigitalIdVerifyIdentityResult,
  DigitalIdVerifiedIdentity,
  DigitalIdRejectionReason,
  DigitalIdOtpChannel,
  DigitalIdSendOtpRequest,
  DigitalIdSendOtpResult,
  DigitalIdVerifyOtpRequest,
  DigitalIdVerifyOtpResult,
} from "./digital-id-port";

export type {
  CentralPollingPort,
  CentralPollingChannel,
  CentralPollingUnavailableReason,
  CentralPollingCheckResult,
  CentralPollingMarkResult,
} from "./central-polling-port";
