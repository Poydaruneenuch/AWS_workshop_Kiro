/**
 * EligibilityRules — pure domain service deciding voting eligibility (US-001).
 *
 * Rule (components.md / civil-registry ACL): a person is eligible iff
 *   1. age ≥ 18 as of `now`,
 *   2. holds a Bangkok (กทม.) household registration, and
 *   3. voting rights are not revoked.
 * Otherwise the decision is ineligible with one stable reason per failed check.
 *
 * Deterministic: the caller supplies `now` (a Clock value); the service never
 * reads system time. A total function of its inputs — trivially testable. Pure
 * TypeScript — no framework / IO imports.
 */

/** Minimum voting age (years). */
export const MINIMUM_VOTING_AGE = 18;

/**
 * Stable reason codes for ineligibility. Aligned with the shared-kernel
 * `CivilRegistryIneligibilityReason` so the ACL and domain agree.
 */
export type IneligibilityReason = "UNDERAGE" | "NO_BKK_REGISTRATION" | "RIGHTS_REVOKED";

/** Non-sensitive facts the eligibility decision is computed from. */
export interface EligibilityFacts {
  /** Date of birth (used to derive age relative to `now`). */
  readonly dateOfBirth: Date;
  /** Whether a Bangkok household registration is on record. */
  readonly hasBangkokHouseholdRegistration: boolean;
  /** Whether voting rights are revoked / suspended. */
  readonly rightsRevoked: boolean;
}

/** The outcome of an eligibility evaluation. */
export interface EligibilityDecision {
  /** Whether the person is eligible to vote. */
  readonly eligible: boolean;
  /** Reasons for ineligibility (empty when eligible). */
  readonly reasons: readonly IneligibilityReason[];
}

/** Pure eligibility decision logic (no mutable state, no IO). */
export class EligibilityRules {
  /** The minimum voting age this ruleset enforces. */
  static readonly minimumAge = MINIMUM_VOTING_AGE;

  /**
   * Evaluates eligibility for the supplied facts as of `now`.
   * Reasons are emitted in a stable order: UNDERAGE, NO_BKK_REGISTRATION,
   * RIGHTS_REVOKED.
   */
  static evaluate(facts: EligibilityFacts, now: Date): EligibilityDecision {
    const reasons: IneligibilityReason[] = [];

    if (EligibilityRules.ageAt(facts.dateOfBirth, now) < MINIMUM_VOTING_AGE) {
      reasons.push("UNDERAGE");
    }
    if (!facts.hasBangkokHouseholdRegistration) {
      reasons.push("NO_BKK_REGISTRATION");
    }
    if (facts.rightsRevoked) {
      reasons.push("RIGHTS_REVOKED");
    }

    return { eligible: reasons.length === 0, reasons };
  }

  /** Completed years between `dateOfBirth` and `now` (calendar age). */
  static ageAt(dateOfBirth: Date, now: Date): number {
    let age = now.getFullYear() - dateOfBirth.getFullYear();
    const monthDelta = now.getMonth() - dateOfBirth.getMonth();
    if (monthDelta < 0 || (monthDelta === 0 && now.getDate() < dateOfBirth.getDate())) {
      age -= 1;
    }
    return age;
  }
}
