import { describe, it, expect } from "vitest";
import fc from "fast-check";

import { RegistrationClosedError } from "../errors";
import { OnlineRegistration } from "../online-registration";
import { DistrictCode } from "../value-objects/district-code";
import { RegistrationWindow } from "../value-objects/registration-window";

/**
 * P-VR3 — Registration-window enforcement (correctness.md, validates US-002).
 *
 * For ANY window (`opensAt < closesAt`) and ANY instant `now`, an online
 * registration succeeds IFF the window is open (`opensAt ≤ now < closesAt`) —
 * open boundary inclusive, close boundary exclusive. Outside the window it must
 * fail with RegistrationClosedError, independent of eligibility (the voter is
 * always treated as eligible here).
 *
 * Deterministic: a Clock value (`now`) is supplied. 300 runs with shrinking
 * (Test Configuration in correctness.md).
 */

const MIN = new Date("2000-01-01T00:00:00.000Z").getTime();
const MAX = new Date("2100-01-01T00:00:00.000Z").getTime();

const windowArb: fc.Arbitrary<RegistrationWindow> = fc
  .record({
    opensMs: fc.integer({ min: MIN, max: MAX - 1 }),
    durationMs: fc.integer({ min: 1, max: 365 * 24 * 60 * 60 * 1000 }),
  })
  .map(({ opensMs, durationMs }) =>
    RegistrationWindow.create(new Date(opensMs), new Date(Math.min(opensMs + durationMs, MAX))).unwrap(),
  );

const district = DistrictCode.create("BKK-01").unwrap();

function tryRegister(window: RegistrationWindow, now: Date) {
  return OnlineRegistration.register({
    id: "reg-1",
    voterId: "voter-1",
    electionId: "election-1",
    districtCode: district,
    window,
    now,
    confirmationRef: "CONF-1",
  });
}

describe("P-VR3: Registration-window enforcement", () => {
  it("register succeeds iff the window is open at `now`", () => {
    fc.assert(
      fc.property(windowArb, fc.date({ min: new Date(MIN), max: new Date(MAX) }), (window, now) => {
        const open = window.isOpen(now);
        const result = tryRegister(window, now);
        expect(result.isOk()).toBe(open);
        if (!open) {
          expect(result.unwrapErr()).toBeInstanceOf(RegistrationClosedError);
        }
      }),
      { numRuns: 300 },
    );
  });

  it("isOpen is half-open: opensAt included, closesAt excluded", () => {
    fc.assert(
      fc.property(windowArb, (window) => {
        expect(window.isOpen(window.opensAt)).toBe(true);
        expect(window.isOpen(window.closesAt)).toBe(false);
        expect(window.isOpen(new Date(window.opensAt.getTime() - 1))).toBe(false);
        expect(window.isOpen(new Date(window.closesAt.getTime() - 1))).toBe(true);
      }),
      { numRuns: 300 },
    );
  });
});
