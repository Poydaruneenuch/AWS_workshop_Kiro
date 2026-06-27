/**
 * Self-test: run the reusable ACL port contracts against the in-memory mocks.
 * This both validates the mocks (task 11.2) and demonstrates how other units
 * reuse the contract scaffolding for their own adapters.
 */

import { assertDistrictCode, type VoterRef } from "@election/shared-types";

import {
  InMemoryCentralPolling,
  InMemoryCivilRegistry,
  InMemoryDigitalId,
} from "./index";
import {
  runCentralPollingPortContract,
  runCivilRegistryPortContract,
  runDigitalIdPortContract,
} from "./contract";

runCivilRegistryPortContract("InMemoryCivilRegistry", () => {
  const adapter = new InMemoryCivilRegistry();
  return {
    adapter,
    eligibleNationalId: "1000000000001",
    ineligibleNationalId: "1000000000002", // underage fixture
    makeUnavailable: () => adapter.setUnavailable(true),
  };
});

runDigitalIdPortContract("InMemoryDigitalId", () => {
  const adapter = new InMemoryDigitalId();
  return {
    adapter,
    validAuthorizationCode: "valid-citizen",
    invalidAuthorizationCode: "bogus-code",
    redirectUri: "https://vote.bangkok.go.th/auth/callback",
    correctOtpCode: "123456",
    makeUnavailable: () => adapter.setUnavailable(true),
  };
});

runCentralPollingPortContract("InMemoryCentralPolling", () => {
  const adapter = new InMemoryCentralPolling();
  const freshVoter: VoterRef = {
    voterId: "voter-0001",
    districtCode: assertDistrictCode("BKK-01"),
  };
  return {
    adapter,
    freshVoter,
    makeUnavailable: () => adapter.setUnavailable(true, "timeout"),
  };
});
