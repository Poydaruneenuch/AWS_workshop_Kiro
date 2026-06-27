/**
 * StubCivilRegistryAdapter — Anti-Corruption Layer (ACL) implementation of
 * {@link CivilRegistryPort} for the national Civil Registry (ทะเบียนราษฎร์),
 * used by voter-registration to check voting eligibility (US-001,
 * integration.md §1).
 *
 * ## Current status: STUB (deterministic, self-contained)
 * No Civil Registry specification or credentials are available yet
 * (resources.md → "ฐานข้อมูลทะเบียนราษฎร์ — ยังไม่มี spec/credentials"; design
 * Risk #1, decision D3-1). This adapter is therefore a **production-shaped**
 * deterministic stub: it implements the canonical shared-kernel port the rest
 * of the system already depends on and resolves eligibility from an in-memory
 * fixture set, so the full eligibility flow is exercisable end-to-end today.
 *
 * It is intentionally distinct from the foundation test mock
 * (`apps/api/src/test/mocks/external/civil-registry.mock.ts`): the mock is
 * test-only wiring, whereas this adapter is the production seam where the real
 * REST (mTLS) client plugs in later — swapping the resolver for a live client
 * is a wiring change only, with no application/domain changes.
 *
 * ## Eligibility rule (mirrors the port contract)
 * Eligible ⇔ age ≥ 18, holds a Bangkok (กทม.) household registration with a
 * known district, and voting rights are not revoked. Otherwise the adapter
 * returns an `"ineligible"` result carrying every applicable reason; an unknown
 * national id resolves to `["NOT_FOUND"]`.
 *
 * ## Failure modes
 * A configurable `unavailable` switch makes every call return the explicit
 * `"unavailable"` arm (with `retryable`) so callers can exercise the
 * dependency-unavailable path without a real backend.
 *
 * Outbound adapter — framework / IO is allowed here; the application layer
 * depends only on the {@link CivilRegistryPort} interface.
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

/** Minimum voting age (years) — mirrors the domain `MINIMUM_VOTING_AGE`. */
export const STUB_MINIMUM_VOTING_AGE = 18;

/** A single deterministic Civil Registry fixture keyed by national id. */
export interface StubCivilRegistryRecord {
  /** Age in years as of the reference date (deterministic — no real DOB). */
  readonly age: number;
  /** Whether a Bangkok household registration is on record. */
  readonly hasBangkokHouseholdRegistration: boolean;
  /** Whether voting rights are revoked / suspended. */
  readonly rightsRevoked: boolean;
  /** Registered Bangkok district, when applicable (`BKK-NN`). */
  readonly districtCode?: DistrictCode;
}

/** Construction options for {@link StubCivilRegistryAdapter}. */
export interface StubCivilRegistryAdapterOptions {
  /** Start in "unavailable" mode (every call returns `status: "unavailable"`). */
  readonly unavailable?: boolean;
  /** Whether the unavailable arm advertises `retryable` (default true). */
  readonly retryable?: boolean;
  /** Seed fixtures keyed by national id (replaces the built-in defaults). */
  readonly records?: Readonly<Record<string, StubCivilRegistryRecord>>;
}

/** Default Bangkok district for eligible fixtures. */
const DEFAULT_DISTRICT = toDistrictCode("BKK-01") as DistrictCode;

/**
 * Built-in deterministic fixtures (synthetic national ids — not real people):
 *   - `1000000000001`: eligible (age 35, BKK-01)
 *   - `1000000000002`: underage (age 16)
 *   - `1000000000003`: no Bangkok household registration
 *   - `1000000000004`: voting rights revoked
 */
function defaultRecords(): Record<string, StubCivilRegistryRecord> {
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

export class StubCivilRegistryAdapter implements CivilRegistryPort {
  private readonly records: Map<string, StubCivilRegistryRecord>;
  private unavailable: boolean;
  private retryable: boolean;

  constructor(options: StubCivilRegistryAdapterOptions = {}) {
    this.records = new Map(Object.entries(options.records ?? defaultRecords()));
    this.unavailable = options.unavailable ?? false;
    this.retryable = options.retryable ?? true;
  }

  /** Adds or replaces a fixture for a national id (test/seed convenience). */
  setRecord(nationalId: string, record: StubCivilRegistryRecord): void {
    this.records.set(nationalId, record);
  }

  /** Toggles the "unavailable" failure mode used to exercise fallbacks. */
  setUnavailable(unavailable: boolean, retryable = true): void {
    this.unavailable = unavailable;
    this.retryable = retryable;
  }

  /** {@inheritDoc CivilRegistryPort.checkEligibility} */
  async checkEligibility(
    request: CivilRegistryCheckEligibilityRequest,
  ): Promise<CivilRegistryEligibilityResult> {
    // TODO: replace with a real REST (mTLS) client call to the Civil Registry.
    if (this.unavailable) {
      return {
        status: "unavailable",
        retryable: this.retryable,
        message: "civil-registry stub is in unavailable mode",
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
    if (record.age < STUB_MINIMUM_VOTING_AGE) {
      reasons.push("UNDERAGE");
    }
    if (!record.hasBangkokHouseholdRegistration || !record.districtCode) {
      reasons.push("NO_BKK_REGISTRATION");
    }
    if (record.rightsRevoked) {
      reasons.push("RIGHTS_REVOKED");
    }

    if (reasons.length > 0) {
      return { status: "ineligible", reasons, facts };
    }

    // Eligible — districtCode is guaranteed present by the NO_BKK_REGISTRATION guard.
    return {
      status: "eligible",
      districtCode: record.districtCode as DistrictCode,
      facts,
    };
  }
}
