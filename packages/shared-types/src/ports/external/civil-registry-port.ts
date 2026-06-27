/**
 * CivilRegistryPort — Anti-Corruption Layer (ACL) contract for the national
 * Civil Registry (ทะเบียนราษฎร์), used by the voter-registration unit to check
 * voting eligibility (integration.md §1).
 *
 * Eligibility rule: age ≥ 18, holds a Bangkok (กทม.) household registration,
 * and voting rights are not revoked.
 *
 * Pure TypeScript — no framework / IO imports and no dependency on the domain
 * `Result` class. Outcomes are modelled as a self-contained discriminated
 * union (including an explicit `"unavailable"` arm) so callers can branch
 * without importing infrastructure types. The infrastructure adapter maps a
 * provider timeout/outage to the `"unavailable"` arm (and/or throws
 * `DependencyUnavailableError`); PDPA forbids caching PII beyond what is needed.
 */

import type { DistrictCode } from "../../kernel/district-code";

/** Why a person is not eligible to vote (per the Civil Registry). */
export type CivilRegistryIneligibilityReason =
  /** Age is below 18 as of the reference date. */
  | "UNDERAGE"
  /** No Bangkok (กทม.) household registration on record. */
  | "NO_BKK_REGISTRATION"
  /** Voting rights are revoked or suspended. */
  | "RIGHTS_REVOKED"
  /** No matching record found in the Civil Registry. */
  | "NOT_FOUND";

/** Request to verify a person's voting eligibility. */
export interface CivilRegistryCheckEligibilityRequest {
  /**
   * Thai national identification number presented at the ACL boundary. Never
   * persisted by inner layers (PDPA + unlinkability); the adapter resolves it
   * to an opaque district-scoped result.
   */
  readonly nationalId: string;
  /**
   * Optional ISO-8601 reference date used for the age calculation. Defaults to
   * the provider's current date when omitted.
   */
  readonly asOf?: string;
}

/** Non-sensitive facts backing an eligibility decision. */
export interface CivilRegistryEligibilityFacts {
  /** Computed age (years) as of the reference date. */
  readonly age: number;
  /** Whether a Bangkok household registration is on record. */
  readonly hasBangkokHouseholdRegistration: boolean;
  /** Whether voting rights are revoked/suspended. */
  readonly rightsRevoked: boolean;
  /** Registered Bangkok district, when known. */
  readonly districtCode?: DistrictCode;
}

/**
 * Outcome of {@link CivilRegistryPort.checkEligibility}. Discriminated on
 * `status` — exhaustively switch over the arms.
 */
export type CivilRegistryEligibilityResult =
  | {
      /** The person is eligible to vote. */
      readonly status: "eligible";
      /** District the eligible voter is registered in. */
      readonly districtCode: DistrictCode;
      /** Supporting facts. */
      readonly facts: CivilRegistryEligibilityFacts;
    }
  | {
      /** The person is not eligible to vote. */
      readonly status: "ineligible";
      /** One or more reasons for ineligibility (non-empty). */
      readonly reasons: readonly CivilRegistryIneligibilityReason[];
      /** Supporting facts. */
      readonly facts: CivilRegistryEligibilityFacts;
    }
  | {
      /** The Civil Registry could not be reached / timed out. */
      readonly status: "unavailable";
      /** Whether the caller may safely retry. */
      readonly retryable: boolean;
      /** Optional non-sensitive diagnostic message. */
      readonly message?: string;
    };

/** ACL port for Civil Registry eligibility checks (implemented in infrastructure). */
export interface CivilRegistryPort {
  /** Resolves the voting-eligibility outcome for the given person. */
  checkEligibility(
    request: CivilRegistryCheckEligibilityRequest,
  ): Promise<CivilRegistryEligibilityResult>;
}
