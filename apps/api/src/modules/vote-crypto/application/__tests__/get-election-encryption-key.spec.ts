/**
 * Unit tests — GetElectionEncryptionKey use case (US-011).
 *
 * Covers: returning the published key + group params, and the key-unavailable
 * fail-closed path (ElectionKeyUnavailableError → 503 KEY_UNAVAILABLE). Runs in
 * the `unit` Vitest project (no IO).
 */
import { describe, expect, it } from "vitest";

import { GetElectionEncryptionKey } from "../index";
import { FakeElectionKeyProvider, TEST_PUBLIC_KEY_HEX, testElectionKey } from "./fakes";

const ELECTION = "election-1";

describe("GetElectionEncryptionKey", () => {
  it("returns the election public key + scheme + curve", async () => {
    const keyProvider = new FakeElectionKeyProvider(testElectionKey(ELECTION));
    const useCase = new GetElectionEncryptionKey({ keyProvider });

    const result = await useCase.execute({ electionId: ELECTION });

    expect(result.isOk()).toBe(true);
    expect(result.unwrap()).toEqual({
      electionId: ELECTION,
      scheme: "exponential-elgamal",
      curve: "secp256k1",
      publicKeyHex: TEST_PUBLIC_KEY_HEX,
    });
  });

  it("fails closed with ElectionKeyUnavailableError when no key is available", async () => {
    const keyProvider = new FakeElectionKeyProvider(null);
    const useCase = new GetElectionEncryptionKey({ keyProvider });

    const result = await useCase.execute({ electionId: ELECTION });

    expect(result.isErr()).toBe(true);
    const error = result.unwrapErr();
    expect(error.constructor.name).toBe("ElectionKeyUnavailableError");
    expect(error.code).toBe("DEPENDENCY_UNAVAILABLE");
  });
});
