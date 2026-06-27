/**
 * Unit tests — CheckEligibility use case (US-001).
 *
 * Uses the foundation InMemoryCivilRegistry mock plus in-memory port fakes.
 * Covers eligible / ineligible / dependency-unavailable outcomes, the non-PII
 * cache path, and voter upsert. Runs in the `unit` Vitest project (no IO).
 */

import { describe, expect, it } from "vitest";

import { InMemoryCivilRegistry } from "../../../../test/mocks/external";
import { CheckEligibility } from "../index";
import { FakeClock, InMemoryEligibilityCache, InMemoryVoterRepository } from "./fakes";

const SALT = "vr-test-salt";
const ELIGIBLE_ID = "1000000000001"; // age 35, BKK-01
const UNDERAGE_ID = "1000000000002"; // age 16
const NO_BKK_ID = "1000000000003"; // no Bangkok registration
const REVOKED_ID = "1000000000004"; // rights revoked

function makeHarness(civilRegistry = new InMemoryCivilRegistry()) {
  const eligibilityCache = new InMemoryEligibilityCache();
  const voters = new InMemoryVoterRepository();
  const clock = new FakeClock();
  const checkEligibility = new CheckEligibility({
    civilRegistry,
    eligibilityCache,
    voters,
    clock,
    nationalIdSalt: SALT,
  });
  return { checkEligibility, civilRegistry, eligibilityCache, voters, clock };
}

describe("CheckEligibility", () => {
  it("returns eligible + districtCode, upserts the voter, and caches the result", async () => {
    const h = makeHarness();

    const result = await h.checkEligibility.execute({ nationalId: ELIGIBLE_ID });

    expect(result.isOk()).toBe(true);
    const outcome = result.unwrap();
    expect(outcome.eligible).toBe(true);
    if (outcome.eligible) {
      expect(outcome.districtCode).toBe("BKK-01");
      expect(outcome.voterId).toMatch(/^voter-/);
      // The voter is resolvable by the returned id (upserted).
      expect(await h.voters.findById(outcome.voterId)).not.toBeNull();
    }
    // The non-PII result was cached.
    expect(h.eligibilityCache.writes).toBe(1);
  });

  it("returns ineligible with UNDERAGE for an underage person", async () => {
    const h = makeHarness();

    const outcome = (await h.checkEligibility.execute({ nationalId: UNDERAGE_ID })).unwrap();

    expect(outcome.eligible).toBe(false);
    if (!outcome.eligible) {
      expect(outcome.reasons).toContain("UNDERAGE");
    }
  });

  it("returns ineligible with NO_BKK_REGISTRATION when not registered in Bangkok", async () => {
    const h = makeHarness();

    const outcome = (await h.checkEligibility.execute({ nationalId: NO_BKK_ID })).unwrap();

    expect(outcome.eligible).toBe(false);
    if (!outcome.eligible) {
      expect(outcome.reasons).toContain("NO_BKK_REGISTRATION");
    }
  });

  it("returns ineligible with RIGHTS_REVOKED when voting rights are revoked", async () => {
    const h = makeHarness();

    const outcome = (await h.checkEligibility.execute({ nationalId: REVOKED_ID })).unwrap();

    expect(outcome.eligible).toBe(false);
    if (!outcome.eligible) {
      expect(outcome.reasons).toContain("RIGHTS_REVOKED");
    }
  });

  it("maps a civil-registry outage to DEPENDENCY_UNAVAILABLE", async () => {
    const civilRegistry = new InMemoryCivilRegistry({ unavailable: true });
    const h = makeHarness(civilRegistry);

    const result = await h.checkEligibility.execute({ nationalId: ELIGIBLE_ID });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("DEPENDENCY_UNAVAILABLE");
  });

  it("serves a cache hit without re-querying the civil registry or re-upserting the voter", async () => {
    const civilRegistry = new InMemoryCivilRegistry();
    const h = makeHarness(civilRegistry);

    const first = (await h.checkEligibility.execute({ nationalId: ELIGIBLE_ID })).unwrap();
    expect(first.eligible).toBe(true);
    expect(h.voters.upserts).toBe(1); // miss path upserts once

    // Now make the registry unavailable; a cache hit must still succeed.
    civilRegistry.setUnavailable(true);
    const second = await h.checkEligibility.execute({ nationalId: ELIGIBLE_ID });

    expect(second.isOk()).toBe(true);
    const outcome = second.unwrap();
    expect(outcome.eligible).toBe(true);
    if (outcome.eligible && first.eligible) {
      // Cached opaque voterId is returned as-is (stable).
      expect(outcome.voterId).toBe(first.voterId);
    }
    // The eligible cache hit performed NO extra voter upsert (fix 3).
    expect(h.voters.upserts).toBe(1);
  });

  it("rejects a malformed national id with a validation error", async () => {
    const h = makeHarness();

    const result = await h.checkEligibility.execute({ nationalId: "not-13-digits" });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("VALIDATION_ERROR");
  });
});
