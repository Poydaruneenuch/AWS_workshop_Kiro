/**
 * CheckEligibility — use case backing `POST /api/v1/voter/eligibility/check`
 * (US-001).
 *
 * Flow (components.md): hash the national id (PDPA — never stored raw) → consult
 * the {@link EligibilityCachePort} (non-PII, short TTL) → on a miss, look up the
 * {@link CivilRegistryPort} ACL → apply the pure {@link EligibilityRules} as the
 * authoritative decision → upsert the shared-kernel voter (when eligible) →
 * cache the non-PII result → return `{ eligible, districtCode }` or
 * `{ eligible: false, reasons }`.
 *
 * A civil-registry outage surfaces as a {@link DependencyUnavailableError} (503,
 * api-spec.md). The eligible result additionally carries the opaque `voterId`
 * for in-unit callers (RegisterOnlineVoting); the HTTP layer does not expose it.
 *
 * Orchestration only: depends solely on ports + the domain. Pure TypeScript —
 * no framework / IO imports.
 */

import type { Clock } from "@election/shared-types";

import { AppError, Result, ok, err } from "../../../../core/domain";
import { DependencyUnavailableError } from "../../../../core/domain";
import { EligibilityRules, NationalId } from "../../domain";
import type { EligibilityFacts, IneligibilityReason } from "../../domain";
import type { CivilRegistryEligibilityFacts } from "@election/shared-types";
import type { CivilRegistryPort, EligibilityCachePort, VoterRepository } from "../ports";

/** Request to check a person's voting eligibility. */
export interface CheckEligibilityRequest {
  /** Raw Thai national id (13 digits). Hashed immediately; never persisted raw. */
  readonly nationalId: string;
}

/** Discriminated outcome of an eligibility check. */
export type CheckEligibilityResult =
  | {
      /** The person is eligible to vote. */
      readonly eligible: true;
      /** Opaque voter id (upserted). For in-unit use; not exposed over HTTP. */
      readonly voterId: string;
      /** District the eligible voter is registered in (`BKK-NN`). */
      readonly districtCode: string;
    }
  | {
      /** The person is not eligible to vote. */
      readonly eligible: false;
      /** Stable reasons for ineligibility (non-PII). */
      readonly reasons: readonly IneligibilityReason[];
    };

/** Collaborators required by {@link CheckEligibility}. */
export interface CheckEligibilityDeps {
  readonly civilRegistry: CivilRegistryPort;
  readonly eligibilityCache: EligibilityCachePort;
  readonly voters: VoterRepository;
  readonly clock: Clock;
  /** Salt used to derive the `nationalIdHash` (from config / secrets). */
  readonly nationalIdSalt: string;
}

/** Use case: resolve voting eligibility (cache → ACL → domain rule → upsert). */
export class CheckEligibility {
  constructor(private readonly deps: CheckEligibilityDeps) {}

  async execute(request: CheckEligibilityRequest): Promise<Result<CheckEligibilityResult, AppError>> {
    // (1) Derive the salted hash (PDPA): the raw id is discarded after this.
    const nationalIdResult = NationalId.create(request.nationalId, this.deps.nationalIdSalt);
    if (nationalIdResult.isErr()) {
      return err(nationalIdResult.error);
    }
    const nationalIdHash = nationalIdResult.value.hash;

    // (2) Cache hit — return the non-PII decision directly. The opaque voterId
    //     is cached too, so an eligible hit needs no voter upsert / DB write.
    const cached = await this.deps.eligibilityCache.get(nationalIdHash);
    if (cached !== null) {
      if (cached.eligible) {
        return ok({ eligible: true, voterId: cached.voterId, districtCode: cached.districtCode });
      }
      return ok({ eligible: false, reasons: cached.reasons });
    }

    // (3) Cache miss — consult the Civil Registry ACL.
    const now = this.deps.clock.now();
    const lookup = await this.deps.civilRegistry.checkEligibility({
      nationalId: request.nationalId,
      asOf: now.toISOString(),
    });

    if (lookup.status === "unavailable") {
      return err(
        new DependencyUnavailableError("ระบบทะเบียนราษฎร์ไม่พร้อมใช้งาน กรุณาลองใหม่ภายหลัง", {
          details: { retryable: lookup.retryable },
        }),
      );
    }

    // (4) Apply the authoritative pure domain rule over the ACL's facts.
    const facts = CheckEligibility.toDomainFacts(lookup.facts, now);
    const decision = EligibilityRules.evaluate(facts, now);

    if (!decision.eligible) {
      await this.deps.eligibilityCache.set(nationalIdHash, {
        eligible: false,
        reasons: decision.reasons,
      });
      return ok({ eligible: false, reasons: decision.reasons });
    }

    // (5) Eligible — resolve the district, upsert the voter, cache, and return.
    const districtCode = lookup.status === "eligible" ? lookup.districtCode : lookup.facts.districtCode;
    if (districtCode === undefined) {
      // Defensive: the rule says eligible but no district is known. Treat as a
      // missing Bangkok registration rather than fabricating a district.
      const reasons: IneligibilityReason[] = ["NO_BKK_REGISTRATION"];
      await this.deps.eligibilityCache.set(nationalIdHash, { eligible: false, reasons });
      return ok({ eligible: false, reasons });
    }

    const voter = await this.deps.voters.upsertByNationalIdHash({ nationalIdHash, districtCode });
    await this.deps.eligibilityCache.set(nationalIdHash, {
      eligible: true,
      voterId: voter.voterId,
      districtCode,
    });

    return ok({ eligible: true, voterId: voter.voterId, districtCode });
  }

  /**
   * Anti-corruption mapping: the Civil Registry ACL exposes a computed `age`,
   * while the pure {@link EligibilityRules} is expressed over a date of birth.
   * Project the age back to a reference birth date relative to `now` (same
   * calendar month/day) so `EligibilityRules.ageAt` recovers exactly `age` —
   * keeping the domain rule the single source of truth for the decision.
   */
  private static toDomainFacts(facts: CivilRegistryEligibilityFacts, now: Date): EligibilityFacts {
    const dateOfBirth = new Date(now.getFullYear() - facts.age, now.getMonth(), now.getDate());
    return {
      dateOfBirth,
      hasBangkokHouseholdRegistration: facts.hasBangkokHouseholdRegistration,
      rightsRevoked: facts.rightsRevoked,
    };
  }
}
