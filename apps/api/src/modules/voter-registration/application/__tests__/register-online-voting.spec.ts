/**
 * Unit tests — RegisterOnlineVoting use case (US-002).
 *
 * Uses the foundation InMemoryCivilRegistry mock plus in-memory port fakes.
 * Covers the happy path, registration-window enforcement (P-VR3), eligibility
 * gating, and duplicate-registration rejection. Runs in the `unit` Vitest
 * project (no IO).
 */

import { describe, expect, it } from "vitest";

import { InMemoryCivilRegistry } from "../../../../test/mocks/external";
import { RegistrationWindow } from "../../domain";
import { CheckEligibility, RegisterOnlineVoting } from "../index";
import {
  FakeClock,
  InMemoryEligibilityCache,
  InMemoryRegistrationRepository,
  InMemoryRegistrationWindowRepository,
  InMemoryVoterRepository,
  RecordingAuditWriter,
  RecordingEventBus,
} from "./fakes";

const SALT = "vr-test-salt";
const ELIGIBLE_ID = "1000000000001";
const UNDERAGE_ID = "1000000000002";
const ELECTION = "election-1";

// FakeClock default is 2026-03-01 — these bounds bracket it (open).
const OPEN_WINDOW = RegistrationWindow.create(
  new Date("2026-02-01T00:00:00.000Z"),
  new Date("2026-04-01T00:00:00.000Z"),
).unwrap();
const CLOSED_WINDOW = RegistrationWindow.create(
  new Date("2026-01-01T00:00:00.000Z"),
  new Date("2026-02-01T00:00:00.000Z"),
).unwrap();

function makeHarness(options: { window?: RegistrationWindow | null } = {}) {
  const civilRegistry = new InMemoryCivilRegistry();
  const eligibilityCache = new InMemoryEligibilityCache();
  const voters = new InMemoryVoterRepository();
  const clock = new FakeClock();
  const registrationWindows = new InMemoryRegistrationWindowRepository();
  const registrations = new InMemoryRegistrationRepository();
  const eventBus = new RecordingEventBus();
  const auditWriter = new RecordingAuditWriter();

  if (options.window !== null) {
    registrationWindows.seed(ELECTION, options.window ?? OPEN_WINDOW);
  }

  const checkEligibility = new CheckEligibility({
    civilRegistry,
    eligibilityCache,
    voters,
    clock,
    nationalIdSalt: SALT,
  });
  const register = new RegisterOnlineVoting({
    checkEligibility,
    registrationWindows,
    registrations,
    eventBus,
    auditWriter,
    clock,
  });

  return { register, registrations, eventBus, auditWriter, clock };
}

describe("RegisterOnlineVoting", () => {
  it("registers an eligible voter inside the open window and publishes the event", async () => {
    const h = makeHarness();

    const result = await h.register.execute({ nationalId: ELIGIBLE_ID, electionId: ELECTION });

    expect(result.isOk()).toBe(true);
    const outcome = result.unwrap();
    expect(outcome.status).toBe("REGISTERED");
    expect(outcome.districtCode).toBe("BKK-01");
    expect(outcome.confirmationRef).toBeTruthy();
    expect(outcome.registrationId).toBeTruthy();

    expect(h.eventBus.names()).toContain("registration.voter.registered-online");
    expect(h.auditWriter.actions()).toContain("VoterRegisteredOnline");
  });

  it("rejects with REGISTRATION_CLOSED outside the window (independent of eligibility) — P-VR3", async () => {
    const h = makeHarness({ window: CLOSED_WINDOW });

    const result = await h.register.execute({ nationalId: ELIGIBLE_ID, electionId: ELECTION });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().name).toBe("RegistrationClosedError");
    // No registration event was published.
    expect(h.eventBus.names()).not.toContain("registration.voter.registered-online");
  });

  it("treats a missing window as registration closed", async () => {
    const h = makeHarness({ window: null });

    const result = await h.register.execute({ nationalId: ELIGIBLE_ID, electionId: ELECTION });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().name).toBe("RegistrationClosedError");
  });

  it("rejects an ineligible voter with NotEligibleError", async () => {
    const h = makeHarness();

    const result = await h.register.execute({ nationalId: UNDERAGE_ID, electionId: ELECTION });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().name).toBe("NotEligibleError");
    expect(result.unwrapErr().code).toBe("FORBIDDEN");
  });

  it("rejects a duplicate registration with AlreadyRegisteredError", async () => {
    const h = makeHarness();

    const first = await h.register.execute({ nationalId: ELIGIBLE_ID, electionId: ELECTION });
    expect(first.isOk()).toBe(true);

    const second = await h.register.execute({ nationalId: ELIGIBLE_ID, electionId: ELECTION });
    expect(second.isErr()).toBe(true);
    expect(second.unwrapErr().name).toBe("AlreadyRegisteredError");
    expect(second.unwrapErr().code).toBe("CONFLICT");
  });
});
