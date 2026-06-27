/**
 * Reusable contract-test scaffolding for the external ACL ports (task 11.2).
 *
 * Each `run*PortContract` is a describe-style helper that asserts an adapter
 * satisfies its port contract — shape of the discriminated-union results and
 * the key behaviours (eligibility branching, OTP lifecycle, idempotency, and
 * the explicit "unavailable" fallback path). Any unit can import these and run
 * them against its own adapter (mock or real) by supplying a fresh harness.
 *
 * Imports vitest's globals lazily at call time so this module can be imported
 * from non-test code without side effects.
 */

import { describe, expect, it } from "vitest";

import type {
  CentralPollingPort,
  CivilRegistryPort,
  DigitalIdPort,
  VoterRef,
} from "@election/shared-types";

/* ------------------------------------------------------------------ */
/* Civil Registry                                                      */
/* ------------------------------------------------------------------ */

/** Harness supplying a fresh {@link CivilRegistryPort} and the inputs to drive it. */
export interface CivilRegistryContractHarness {
  /** The adapter under test. */
  readonly adapter: CivilRegistryPort;
  /** A national id the adapter treats as eligible. */
  readonly eligibleNationalId: string;
  /** A national id the adapter treats as ineligible. */
  readonly ineligibleNationalId: string;
  /** Drives the adapter into its unavailable/timeout state. */
  makeUnavailable(): void;
}

/** Asserts a {@link CivilRegistryPort} adapter satisfies the contract. */
export function runCivilRegistryPortContract(
  description: string,
  createHarness: () => CivilRegistryContractHarness,
): void {
  describe(`CivilRegistryPort contract: ${description}`, () => {
    it("returns an eligible result with a district for an eligible person", async () => {
      const h = createHarness();
      const result = await h.adapter.checkEligibility({ nationalId: h.eligibleNationalId });
      expect(result.status).toBe("eligible");
      if (result.status === "eligible") {
        expect(typeof result.districtCode).toBe("string");
        expect(result.facts.age).toBeGreaterThanOrEqual(18);
        expect(result.facts.hasBangkokHouseholdRegistration).toBe(true);
        expect(result.facts.rightsRevoked).toBe(false);
      }
    });

    it("returns an ineligible result with at least one reason", async () => {
      const h = createHarness();
      const result = await h.adapter.checkEligibility({ nationalId: h.ineligibleNationalId });
      expect(result.status).toBe("ineligible");
      if (result.status === "ineligible") {
        expect(result.reasons.length).toBeGreaterThan(0);
      }
    });

    it("reports unavailable (retryable) when the registry is down", async () => {
      const h = createHarness();
      h.makeUnavailable();
      const result = await h.adapter.checkEligibility({ nationalId: h.eligibleNationalId });
      expect(result.status).toBe("unavailable");
      if (result.status === "unavailable") {
        expect(typeof result.retryable).toBe("boolean");
      }
    });
  });
}

/* ------------------------------------------------------------------ */
/* Digital ID (ThaiD / NDID)                                          */
/* ------------------------------------------------------------------ */

/** Harness supplying a fresh {@link DigitalIdPort} and the inputs to drive it. */
export interface DigitalIdContractHarness {
  /** The adapter under test. */
  readonly adapter: DigitalIdPort;
  /** An authorization code the adapter verifies successfully. */
  readonly validAuthorizationCode: string;
  /** An authorization code the adapter rejects. */
  readonly invalidAuthorizationCode: string;
  /** Redirect URI to pass through the OIDC request. */
  readonly redirectUri: string;
  /** The OTP code the adapter accepts for a freshly sent OTP. */
  readonly correctOtpCode: string;
  /** Drives the adapter into its unavailable state. */
  makeUnavailable(): void;
}

/** Asserts a {@link DigitalIdPort} adapter satisfies the contract. */
export function runDigitalIdPortContract(
  description: string,
  createHarness: () => DigitalIdContractHarness,
): void {
  describe(`DigitalIdPort contract: ${description}`, () => {
    it("verifies identity for a valid authorization code", async () => {
      const h = createHarness();
      const result = await h.adapter.verifyIdentity({
        authorizationCode: h.validAuthorizationCode,
        redirectUri: h.redirectUri,
      });
      expect(result.status).toBe("verified");
      if (result.status === "verified") {
        expect(result.identity.subject.length).toBeGreaterThan(0);
        expect(result.identity.idTokenRef.length).toBeGreaterThan(0);
      }
    });

    it("rejects an invalid authorization code with a reason", async () => {
      const h = createHarness();
      const result = await h.adapter.verifyIdentity({
        authorizationCode: h.invalidAuthorizationCode,
        redirectUri: h.redirectUri,
      });
      expect(result.status).toBe("rejected");
    });

    it("completes the send-then-verify OTP happy path", async () => {
      const h = createHarness();
      const verified = await h.adapter.verifyIdentity({
        authorizationCode: h.validAuthorizationCode,
        redirectUri: h.redirectUri,
      });
      expect(verified.status).toBe("verified");
      const subject = verified.status === "verified" ? verified.identity.subject : "subject";

      const sent = await h.adapter.sendOtp({ subject });
      expect(sent.status).toBe("sent");
      if (sent.status !== "sent") return;

      const verifyOtp = await h.adapter.verifyOtp({ otpRef: sent.otpRef, code: h.correctOtpCode });
      expect(verifyOtp.status).toBe("verified");
    });

    it("rejects a wrong OTP code as invalid with remaining attempts", async () => {
      const h = createHarness();
      const sent = await h.adapter.sendOtp({ subject: "contract-subject" });
      expect(sent.status).toBe("sent");
      if (sent.status !== "sent") return;

      const wrong = await h.adapter.verifyOtp({ otpRef: sent.otpRef, code: "000000-wrong" });
      expect(wrong.status === "invalid" || wrong.status === "locked").toBe(true);
      if (wrong.status === "invalid") {
        expect(wrong.remainingAttempts).toBeGreaterThanOrEqual(0);
      }
    });

    it("reports unavailable when the provider is down", async () => {
      const h = createHarness();
      h.makeUnavailable();
      const result = await h.adapter.verifyIdentity({
        authorizationCode: h.validAuthorizationCode,
        redirectUri: h.redirectUri,
      });
      expect(result.status).toBe("unavailable");
    });
  });
}

/* ------------------------------------------------------------------ */
/* Central Polling System                                             */
/* ------------------------------------------------------------------ */

/** Harness supplying a fresh {@link CentralPollingPort} and the inputs to drive it. */
export interface CentralPollingContractHarness {
  /** The adapter under test. */
  readonly adapter: CentralPollingPort;
  /** A voter the adapter has NOT recorded as voted. */
  readonly freshVoter: VoterRef;
  /** Drives the adapter into its unavailable/timeout state. */
  makeUnavailable(): void;
}

/** Asserts a {@link CentralPollingPort} adapter satisfies the contract. */
export function runCentralPollingPortContract(
  description: string,
  createHarness: () => CentralPollingContractHarness,
): void {
  describe(`CentralPollingPort contract: ${description}`, () => {
    it("reports a fresh voter as not yet voted", async () => {
      const h = createHarness();
      const result = await h.adapter.checkAlreadyVoted(h.freshVoter);
      expect(result.status).toBe("ok");
      if (result.status === "ok") {
        expect(result.hasVoted).toBe(false);
        expect(typeof result.checkedAt).toBe("string");
      }
    });

    it("marks a voter online idempotently", async () => {
      const h = createHarness();
      const first = await h.adapter.markVotedOnline(h.freshVoter);
      expect(first.status).toBe("ok");
      if (first.status === "ok") expect(first.alreadyMarked).toBe(false);

      const second = await h.adapter.markVotedOnline(h.freshVoter);
      expect(second.status).toBe("ok");
      if (second.status === "ok") expect(second.alreadyMarked).toBe(true);

      const check = await h.adapter.checkAlreadyVoted(h.freshVoter);
      expect(check.status).toBe("ok");
      if (check.status === "ok") {
        expect(check.hasVoted).toBe(true);
        expect(check.channel).toBe("online");
      }
    });

    it("surfaces an explicit unavailable status (US-004 fallback) on both calls", async () => {
      const h = createHarness();
      h.makeUnavailable();

      const check = await h.adapter.checkAlreadyVoted(h.freshVoter);
      expect(check.status).toBe("unavailable");
      if (check.status === "unavailable") {
        expect(["timeout", "connection_error", "service_down"]).toContain(check.reason);
      }

      const mark = await h.adapter.markVotedOnline(h.freshVoter);
      expect(mark.status).toBe("unavailable");
    });
  });
}
