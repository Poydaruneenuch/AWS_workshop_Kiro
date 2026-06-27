/**
 * Contract test (task 4.3) — {@link TrustedDealerKeyLifecycle}.
 *
 * Asserts the interim trusted-dealer adapter satisfies BOTH key ports and the
 * threshold-crypto properties the design relies on, WITHOUT a database (an
 * in-memory {@link ElectionThresholdKeyStore} fake) and with the real
 * envelope {@link CryptoService} (LocalKmsAdapter-backed) so the at-rest
 * encryption is exercised end to end:
 *   - ElectionKeyProviderPort: getElectionPublicKey returns the published key +
 *     { scheme, curve }, and `null` before any key is generated (fail-closed);
 *   - ElectionKeyLifecyclePort: getThresholdKey returns the k-of-n parameters +
 *     each share's PUBLIC point as a ReadonlyMap<number, ECPoint>, and `null`
 *     before generation;
 *   - the published publicKeyHex deserializes to a valid curve point and equals
 *     `sk·G` for the (deterministic) split secret;
 *   - shares are stored ENCRYPTED at rest (the persisted blob is not the raw
 *     scalar) yet round-trip via `loadShares` to shares that recombine to `sk`;
 *   - the published share publics verify real partial decryptions (DLEQ) and a
 *     `k`-of-`n` threshold decrypt recovers the plaintext — the verifiable
 *     decryption contract SubmitDecryptionKeyShare / TallyVotes depend on;
 *   - generating a second key for the same election fails closed (ConflictError).
 *
 * Runs in the fast unit tier (pure computation, no IO). Uses the real
 * `@election/crypto` primitives + the foundation envelope CryptoService.
 */
import {
  combinePartials,
  deserializePublicKey,
  discreteLog,
  encrypt,
  mulG,
  partialDecrypt,
  pointToHex,
  randomScalar,
  recombineSecret,
  reduceScalar,
  scalarToBytes,
  serializePublicKey,
  verifyPartial,
} from "@election/crypto";
import { describe, expect, it } from "vitest";

import { ConflictError } from "../../../../core/domain";
import { LocalKmsAdapter } from "../../../../core/infrastructure/crypto";
import { EnvelopeCryptoService } from "@election/crypto";

import type {
  ElectionThresholdKeyRecord,
  ElectionThresholdKeyStore,
} from "./election-threshold-key.store";
import { THRESHOLD_CURVE, THRESHOLD_SCHEME, TrustedDealerKeyLifecycle } from "./trusted-dealer-key-lifecycle";

/** In-memory {@link ElectionThresholdKeyStore} (one row per election). */
class InMemoryThresholdKeyStore implements ElectionThresholdKeyStore {
  private readonly byElection = new Map<string, ElectionThresholdKeyRecord>();

  async findByElection(electionId: string): Promise<ElectionThresholdKeyRecord | null> {
    return this.byElection.get(electionId) ?? null;
  }

  async insert(record: ElectionThresholdKeyRecord): Promise<void> {
    this.byElection.set(record.electionId, record);
  }

  /** Test helper: read the raw persisted row. */
  peek(electionId: string): ElectionThresholdKeyRecord | undefined {
    return this.byElection.get(electionId);
  }
}

function buildLifecycle(): { lifecycle: TrustedDealerKeyLifecycle; store: InMemoryThresholdKeyStore } {
  const store = new InMemoryThresholdKeyStore();
  const crypto = new EnvelopeCryptoService(new LocalKmsAdapter({ seed: "counting-results-test" }));
  const lifecycle = new TrustedDealerKeyLifecycle({ store, crypto });
  return { lifecycle, store };
}

const ELECTION = "11111111-1111-1111-1111-111111111111";

describe("TrustedDealerKeyLifecycle", () => {
  it("returns null for both ports before a key is generated (fail-closed)", async () => {
    const { lifecycle } = buildLifecycle();

    expect(await lifecycle.getThresholdKey(ELECTION)).toBeNull();
    expect(await lifecycle.getElectionPublicKey(ELECTION)).toBeNull();
  });

  it("getElectionPublicKey conforms to the ElectionKeyProviderPort shape", async () => {
    const { lifecycle } = buildLifecycle();
    await lifecycle.generateThresholdKey({ electionId: ELECTION, threshold: 2, trusteeCount: 3 });

    const view = await lifecycle.getElectionPublicKey(ELECTION);
    expect(view).toEqual({
      electionId: ELECTION,
      publicKeyHex: expect.any(String),
      scheme: THRESHOLD_SCHEME,
      curve: THRESHOLD_CURVE,
    });
    // The published key deserializes to a valid on-curve point (round-trips).
    const point = deserializePublicKey(view!.publicKeyHex);
    expect(serializePublicKey(point)).toBe(view!.publicKeyHex);
  });

  it("getThresholdKey publishes k-of-n + share public points (no secret)", async () => {
    const { lifecycle } = buildLifecycle();
    const sk = 1234567890123456789n;
    const generated = await lifecycle.generateThresholdKey({
      electionId: ELECTION,
      threshold: 2,
      trusteeCount: 3,
      secretKey: sk,
    });

    const view = await lifecycle.getThresholdKey(ELECTION);
    expect(view).not.toBeNull();
    expect(view!.threshold).toBe(2);
    expect(view!.trusteeCount).toBe(3);
    expect(view!.publicKeyHex).toBe(generated.publicKeyHex);
    // pk = sk·G for the deterministic split secret.
    expect(view!.publicKeyHex).toBe(pointToHex(mulG(reduceScalar(sk))));
    // n share public points keyed by Shamir index 1..n.
    expect([...view!.sharePublics.keys()].sort((a, b) => a - b)).toEqual([1, 2, 3]);
  });

  it("stores shares ENCRYPTED at rest yet round-trips them to recombine sk", async () => {
    const { lifecycle, store } = buildLifecycle();
    const sk = 987654321987654321n;
    await lifecycle.generateThresholdKey({
      electionId: ELECTION,
      threshold: 2,
      trusteeCount: 3,
      secretKey: sk,
    });

    // The persisted share blob is NOT the raw scalar bytes (it is KMS-enveloped).
    const row = store.peek(ELECTION)!;
    const rawShareBytesB64 = Buffer.from(scalarToBytes(1n)).toString("base64");
    for (const blob of Object.values(row.encryptedShares)) {
      expect(blob).not.toBe(rawShareBytesB64);
      // An envelope is materially larger than a bare 32-byte scalar.
      expect(Buffer.from(blob, "base64").length).toBeGreaterThan(32);
    }

    // Decrypt + recombine any k=2 shares → sk; pk = sk·G.
    const shares = await lifecycle.loadShares(ELECTION);
    expect(shares).not.toBeNull();
    expect(shares!).toHaveLength(3);
    const recombined = recombineSecret([shares![0]!, shares![1]!]);
    expect(recombined).toBe(reduceScalar(sk));
    expect(pointToHex(mulG(recombined))).toBe(row.publicKeyHex);
  });

  it("published share publics verify partial decryptions and threshold-decrypt the plaintext", async () => {
    const { lifecycle } = buildLifecycle();
    await lifecycle.generateThresholdKey({ electionId: ELECTION, threshold: 2, trusteeCount: 3 });
    const view = (await lifecycle.getThresholdKey(ELECTION))!;
    const shares = (await lifecycle.loadShares(ELECTION))!;

    // Encrypt a tally-scale plaintext under the published public key.
    const pk = deserializePublicKey(view.publicKeyHex);
    const m = 7;
    const ct = encrypt(pk, m, randomScalar());

    // Two trustees produce verifiable partial decryptions of c1.
    const chosen = [shares[0]!, shares[1]!];
    const partials = chosen.map((share) => partialDecrypt(share, ct.c1));
    for (const partial of partials) {
      const sharePub = view.sharePublics.get(partial.index)!;
      expect(verifyPartial(sharePub, ct.c1, partial.partial, partial.proof)).toBe(true);
    }

    // Combine ≥ k partials → M = sk·c1; recover m by bounded discrete log.
    const M = combinePartials(ct, partials, view.threshold);
    expect(discreteLog(ct.c2.subtract(M), 100)).toBe(m);
  });

  it("fails closed when a key already exists for the election (ConflictError)", async () => {
    const { lifecycle } = buildLifecycle();
    await lifecycle.generateThresholdKey({ electionId: ELECTION, threshold: 2, trusteeCount: 3 });

    await expect(
      lifecycle.generateThresholdKey({ electionId: ELECTION, threshold: 2, trusteeCount: 3 }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});
