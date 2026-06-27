import { describe, it, expect } from "vitest";

import { EligibilityRules, MINIMUM_VOTING_AGE } from "../eligibility-rules";

const now = new Date("2026-05-01T00:00:00.000Z");

/** A date of birth `years` before `now` (plus an optional day offset). */
function dobYearsBefore(years: number, dayOffset = 0): Date {
  const d = new Date(now.getTime());
  d.setFullYear(d.getFullYear() - years);
  d.setDate(d.getDate() + dayOffset);
  return d;
}

describe("EligibilityRules.evaluate", () => {
  it("is eligible when age ≥ 18, BKK registration, not revoked", () => {
    const decision = EligibilityRules.evaluate(
      { dateOfBirth: dobYearsBefore(20), hasBangkokHouseholdRegistration: true, rightsRevoked: false },
      now,
    );
    expect(decision.eligible).toBe(true);
    expect(decision.reasons).toEqual([]);
  });

  it("is eligible exactly on the 18th birthday", () => {
    const decision = EligibilityRules.evaluate(
      { dateOfBirth: dobYearsBefore(18), hasBangkokHouseholdRegistration: true, rightsRevoked: false },
      now,
    );
    expect(decision.eligible).toBe(true);
  });

  it("is UNDERAGE the day before the 18th birthday", () => {
    const decision = EligibilityRules.evaluate(
      // born 18 years ago but one day after `now` → not yet 18
      { dateOfBirth: dobYearsBefore(18, 1), hasBangkokHouseholdRegistration: true, rightsRevoked: false },
      now,
    );
    expect(decision.eligible).toBe(false);
    expect(decision.reasons).toContain("UNDERAGE");
  });

  it("flags NO_BKK_REGISTRATION", () => {
    const decision = EligibilityRules.evaluate(
      { dateOfBirth: dobYearsBefore(30), hasBangkokHouseholdRegistration: false, rightsRevoked: false },
      now,
    );
    expect(decision.eligible).toBe(false);
    expect(decision.reasons).toEqual(["NO_BKK_REGISTRATION"]);
  });

  it("flags RIGHTS_REVOKED", () => {
    const decision = EligibilityRules.evaluate(
      { dateOfBirth: dobYearsBefore(30), hasBangkokHouseholdRegistration: true, rightsRevoked: true },
      now,
    );
    expect(decision.eligible).toBe(false);
    expect(decision.reasons).toEqual(["RIGHTS_REVOKED"]);
  });

  it("accumulates multiple reasons in a stable order", () => {
    const decision = EligibilityRules.evaluate(
      { dateOfBirth: dobYearsBefore(10), hasBangkokHouseholdRegistration: false, rightsRevoked: true },
      now,
    );
    expect(decision.eligible).toBe(false);
    expect(decision.reasons).toEqual(["UNDERAGE", "NO_BKK_REGISTRATION", "RIGHTS_REVOKED"]);
  });

  it("exposes the minimum voting age", () => {
    expect(MINIMUM_VOTING_AGE).toBe(18);
    expect(EligibilityRules.minimumAge).toBe(18);
  });
});
