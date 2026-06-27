/**
 * Contract test (Wave 5, task 5.1) — {@link StubElectionKeyProvider}.
 *
 * Asserts the dev provider satisfies the {@link ElectionKeyProviderPort}
 * contract and the determinism property the design relies on:
 *   - same electionId ⇒ stable public key (dev/tests can reproduce + decrypt);
 *   - different electionId ⇒ different public key;
 *   - published `publicKeyHex` deserializes to a valid curve point;
 *   - the derived (dev-only) secret key actually decrypts ciphertext encrypted
 *     under the published public key (round-trip — proves the keypair is real).
 *
 * Runs in the fast unit tier (pure computation, no IO). Uses the real
 * `@election/crypto` primitives.
 */
import {
  decrypt,
  deserializePublicKey,
  encrypt,
  randomScalar,
  serializePublicKey,
} from "@election/crypto";
import { describe, expect, it } from "vitest";

import { StubElectionKeyProvider, STUB_CURVE, STUB_SCHEME } from "./stub-election-key-provider";

describe("StubElectionKeyProvider", () => {
  const provider = new StubElectionKeyProvider();

  it("conforms to the ElectionKeyProviderPort shape", async () => {
    const view = await provider.getElectionPublicKey("election-1");

    expect(view).not.toBeNull();
    expect(view).toEqual({
      electionId: "election-1",
      publicKeyHex: expect.any(String),
      scheme: STUB_SCHEME,
      curve: STUB_CURVE,
    });
  });

  it("returns a stable public key for the same electionId", async () => {
    const a = await provider.getElectionPublicKey("election-42");
    const b = await provider.getElectionPublicKey("election-42");

    expect(a?.publicKeyHex).toBe(b?.publicKeyHex);
  });

  it("returns different keys for different electionIds", async () => {
    const a = await provider.getElectionPublicKey("election-a");
    const b = await provider.getElectionPublicKey("election-b");

    expect(a?.publicKeyHex).not.toBe(b?.publicKeyHex);
  });

  it("publishes a publicKeyHex that deserializes to a valid curve point", async () => {
    const view = await provider.getElectionPublicKey("election-7");

    // Throws if not a valid on-curve point; round-trips back to the same hex.
    const point = deserializePublicKey(view!.publicKeyHex);
    expect(serializePublicKey(point)).toBe(view!.publicKeyHex);
  });

  it("deriveKeyPair is deterministic and matches the published public key", async () => {
    const view = await provider.getElectionPublicKey("election-x");
    const pair = StubElectionKeyProvider.deriveKeyPair("election-x");

    expect(serializePublicKey(pair.pk)).toBe(view!.publicKeyHex);
  });

  it("derives a real keypair whose secret decrypts ciphertext under the public key (dev-only)", async () => {
    const { sk, pk } = StubElectionKeyProvider.deriveKeyPair("election-decrypt");

    const m = 3;
    const ct = encrypt(pk, m, randomScalar());

    expect(decrypt(sk, ct)).toBe(m);
  });
});
