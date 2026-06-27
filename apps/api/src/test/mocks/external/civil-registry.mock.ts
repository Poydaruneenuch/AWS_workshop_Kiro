/**
 * InMemoryCivilRegistry — deterministic mock {@link CivilRegistryPort} for
 * development and testing (task 11.2). No IO; configurable records and an
 * explicit "unavailable" mode to exercise the dependency-unavailable path.
 *
 * Test infrastructure only — uses safe placeholder data.
 */

import {
  toDistrictCode,
  type CivilRegistryCheckEligibilityRequest,
  type CivilRegistryEligibilityFacts,
  type CivilRegistryEligibilityResult,
  type CivilRegistryIneligibilityReason,
  type CivilRegistryPort,
  type DistrictCode,
} from "@election/shared-types";

/** A single placeholder Civil Registry record keyed by national id. */
export interface CivilRegistryRecord {
  /** Age in years (used directly — deterministic, no real DOB needed). */
  readonly age: number;
  /** Whether a Bangkok household registration is on record. */
  readonly hasBangkokHouseholdRegistration: boolean;
  /** Whether voting rights are revoked/suspended. */
  readonly rightsRevoked: boolean;
  /** Registered Bangkok district, when applicable. */
  readonly districtCode?: DistrictCode;
}

/** Construction options for {@link InMemoryCivilRegistry}. */
export interface InMemoryCivilRegistryOptions {
  /** Start in "unavailable" mode (every call returns `status: "unavailable"`). */
  readonly unavailable?: boolean;
  /** Whether the unavailable arm advertises `retryable` (default true). */
  readonly retryable?: boolean;
  /** Seed records keyed by national id. */
  readonly records?: Readonly<Record<string, CivilRegistryRecord>>;
}

const DEFAULT_DISTRICT = toDistrictCode("BKK-01") as DistrictCode;

/**
 * Default placeholder fixtures (synthetic national ids — not real people):
 *  - "1000000000001": eligible, BKK-01
 *  - "1000000000002": underage (age 16)
 *  - "1000000000003": no Bangkok household registration
 *  - "1000000000004": voting rights revoked
 */
function defaultRecords(): Record<string, CivilRegistryRecord> {
  return {
    "1000000000001": {
      age: 35,
      hasBangkokHouseholdRegistration: true,
      rightsRevoked: false,
      districtCode: DEFAULT_DISTRICT,
    },
    "1000000000002": {
      age: 16,
      hasBangkokHouseholdRegistration: true,
      rightsRevoked: false,
      districtCode: DEFAULT_DISTRICT,
    },
    "1000000000003": {
      age: 40,
      hasBangkokHouseholdRegistration: false,
      rightsRevoked: false,
    },
    "1000000000004": {
      age: 50,
      hasBangkokHouseholdRegistration: true,
      rightsRevoked: true,
      districtCode: DEFAULT_DISTRICT,
    },
  };
}

/** Minimum voting age. */
const MIN_VOTING_AGE = 18;

export class InMemoryCivilRegistry implements CivilRegistryPort {
  private readonly records: Map<string, CivilRegistryRecord>;
  private unavailable: boolean;
  private retryable: boolean;

  constructor(options: InMemoryCivilRegistryOptions = {}) {
    this.records = new Map(Object.entries(options.records ?? defaultRecords()));
    this.unavailable = options.unavailable ?? false;
    this.retryable = options.retryable ?? true;
  }

  /** Adds or replaces a record for a national id. */
  setRecord(nationalId: string, record: CivilRegistryRecord): void {
    this.records.set(nationalId, record);
  }

  /** Toggles the "unavailable" failure mode (used to exercise fallbacks). */
  setUnavailable(unavailable: boolean, retryable = true): void {
    this.unavailable = unavailable;
    this.retryable = retryable;
  }

  async checkEligibility(
    request: CivilRegistryCheckEligibilityRequest,
  ): Promise<CivilRegistryEligibilityResult> {
    if (this.unavailable) {
      return {
        status: "unavailable",
        retryable: this.retryable,
        message: "civil-registry mock is in unavailable mode",
      };
    }

    const record = this.records.get(request.nationalId);

    if (!record) {
      const facts: CivilRegistryEligibilityFacts = {
        age: 0,
        hasBangkokHouseholdRegistration: false,
        rightsRevoked: false,
      };
      return { status: "ineligible", reasons: ["NOT_FOUND"], facts };
    }

    const facts: CivilRegistryEligibilityFacts = {
      age: record.age,
      hasBangkokHouseholdRegistration: record.hasBangkokHouseholdRegistration,
      rightsRevoked: record.rightsRevoked,
      districtCode: record.districtCode,
    };

    const reasons: CivilRegistryIneligibilityReason[] = [];
    if (record.age < MIN_VOTING_AGE) reasons.push("UNDERAGE");
    if (!record.hasBangkokHouseholdRegistration || !record.districtCode) {
      reasons.push("NO_BKK_REGISTRATION");
    }
    if (record.rightsRevoked) reasons.push("RIGHTS_REVOKED");

    if (reasons.length > 0) {
      return { status: "ineligible", reasons, facts };
    }

    // Eligible — districtCode is guaranteed present by the NO_BKK_REGISTRATION check above.
    return {
      status: "eligible",
      districtCode: record.districtCode as DistrictCode,
      facts,
    };
  }
}
