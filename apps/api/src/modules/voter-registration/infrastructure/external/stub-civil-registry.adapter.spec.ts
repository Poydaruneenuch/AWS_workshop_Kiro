/**
 * Contract + behaviour tests (task 4.1) for {@link StubCivilRegistryAdapter}.
 *
 * Runs the shared {@link runCivilRegistryPortContract} harness (the same one the
 * foundation mocks satisfy) to assert the adapter honours the `CivilRegistryPort`
 * request/response shape, plus adapter-specific behaviour: the deterministic
 * fixtures, every ineligibility reason, and the explicit unavailable arm.
 *
 * Pure — no Docker / IO — so it runs in the unit tier (it is not under
 * `__tests__/` nor `test/integration/`).
 */
import { describe, expect, it } from "vitest";

import { runCivilRegistryPortContract } from "../../../../test/mocks/external/contract";
import { StubCivilRegistryAdapter } from "./stub-civil-registry.adapter";

const ELIGIBLE = "1000000000001";
const UNDERAGE = "1000000000002";
const NO_BKK = "1000000000003";
const REVOKED = "1000000000004";

runCivilRegistryPortContract("StubCivilRegistryAdapter", () => {
  const adapter = new StubCivilRegistryAdapter();
  return {
    adapter,
    eligibleNationalId: ELIGIBLE,
    ineligibleNationalId: UNDERAGE,
    makeUnavailable: () => adapter.setUnavailable(true),
  };
});

describe("StubCivilRegistryAdapter behaviour", () => {
  it("resolves an eligible person with a district and supporting facts", async () => {
    const adapter = new StubCivilRegistryAdapter();
    const result = await adapter.checkEligibility({ nationalId: ELIGIBLE });

    expect(result.status).toBe("eligible");
    if (result.status === "eligible") {
      expect(result.districtCode).toBe("BKK-01");
      expect(result.facts.age).toBeGreaterThanOrEqual(18);
      expect(result.facts.hasBangkokHouseholdRegistration).toBe(true);
      expect(result.facts.rightsRevoked).toBe(false);
    }
  });

  it("reports UNDERAGE for a person below the voting age", async () => {
    const adapter = new StubCivilRegistryAdapter();
    const result = await adapter.checkEligibility({ nationalId: UNDERAGE });

    expect(result.status).toBe("ineligible");
    if (result.status === "ineligible") {
      expect(result.reasons).toContain("UNDERAGE");
    }
  });

  it("reports NO_BKK_REGISTRATION when no Bangkok household is on record", async () => {
    const adapter = new StubCivilRegistryAdapter();
    const result = await adapter.checkEligibility({ nationalId: NO_BKK });

    expect(result.status).toBe("ineligible");
    if (result.status === "ineligible") {
      expect(result.reasons).toContain("NO_BKK_REGISTRATION");
    }
  });

  it("reports RIGHTS_REVOKED when voting rights are revoked", async () => {
    const adapter = new StubCivilRegistryAdapter();
    const result = await adapter.checkEligibility({ nationalId: REVOKED });

    expect(result.status).toBe("ineligible");
    if (result.status === "ineligible") {
      expect(result.reasons).toContain("RIGHTS_REVOKED");
    }
  });

  it("reports NOT_FOUND for an unknown national id", async () => {
    const adapter = new StubCivilRegistryAdapter();
    const result = await adapter.checkEligibility({ nationalId: "0000000000000" });

    expect(result.status).toBe("ineligible");
    if (result.status === "ineligible") {
      expect(result.reasons).toEqual(["NOT_FOUND"]);
    }
  });

  it("honours injected fixtures via setRecord", async () => {
    const adapter = new StubCivilRegistryAdapter({ records: {} });
    adapter.setRecord("1000000000099", {
      age: 22,
      hasBangkokHouseholdRegistration: true,
      rightsRevoked: false,
      districtCode: "BKK-07" as never,
    });

    const result = await adapter.checkEligibility({ nationalId: "1000000000099" });
    expect(result.status).toBe("eligible");
    if (result.status === "eligible") {
      expect(result.districtCode).toBe("BKK-07");
    }
  });

  it("returns the explicit unavailable arm (retryable) when toggled down", async () => {
    const adapter = new StubCivilRegistryAdapter();
    adapter.setUnavailable(true, false);

    const result = await adapter.checkEligibility({ nationalId: ELIGIBLE });
    expect(result.status).toBe("unavailable");
    if (result.status === "unavailable") {
      expect(result.retryable).toBe(false);
    }
  });

  it("is deterministic — repeated calls yield identical results", async () => {
    const adapter = new StubCivilRegistryAdapter();
    const a = await adapter.checkEligibility({ nationalId: ELIGIBLE });
    const b = await adapter.checkEligibility({ nationalId: ELIGIBLE });
    expect(a).toEqual(b);
  });
});
