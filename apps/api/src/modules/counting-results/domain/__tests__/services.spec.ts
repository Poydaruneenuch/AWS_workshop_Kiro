import { describe, it, expect } from "vitest";

import {
  encrypt,
  partialDecrypt,
  randomScalar,
  serializeCiphertext,
  sharePublic,
  thresholdKeyPair,
  type ECPoint,
} from "@election/crypto";

import { HomomorphicTally } from "../services/homomorphic-tally";
import { ThresholdCombiner } from "../services/threshold-combiner";
import { canDecrypt } from "../services/decryption-guard";
import { InvalidDleqProofError, ThresholdNotMetError } from "../errors";

describe("HomomorphicTally", () => {
  it("perCandidate returns [] for an empty ballot group", () => {
    expect(HomomorphicTally.perCandidate([])).toEqual([]);
  });

  it("combines ballots column-wise per candidate", () => {
    const { pk } = thresholdKeyPair(undefined, 2, 3);
    // 2 candidates; ballot1 -> candidate 0, ballot2 -> candidate 1, ballot3 -> candidate 0
    const ballots = [
      [encrypt(pk, 1, randomScalar()), encrypt(pk, 0, randomScalar())],
      [encrypt(pk, 0, randomScalar()), encrypt(pk, 1, randomScalar())],
      [encrypt(pk, 1, randomScalar()), encrypt(pk, 0, randomScalar())],
    ];
    const totals = HomomorphicTally.perCandidate(ballots);
    expect(totals).toHaveLength(2);
  });

  it("throws on ragged ballots (mismatched candidate counts)", () => {
    const { pk } = thresholdKeyPair(undefined, 2, 3);
    const ballots = [
      [encrypt(pk, 1, randomScalar())],
      [encrypt(pk, 0, randomScalar()), encrypt(pk, 1, randomScalar())],
    ];
    expect(() => HomomorphicTally.perCandidate(ballots)).toThrow();
  });

  it("councilTotalsByDistrict aggregates per district", () => {
    const { pk } = thresholdKeyPair(undefined, 2, 3);
    const byDistrict = new Map([
      ["BKK-01", [[encrypt(pk, 1, randomScalar())]]],
      ["BKK-02", [[encrypt(pk, 0, randomScalar())], [encrypt(pk, 1, randomScalar())]]],
    ]);
    const out = HomomorphicTally.councilTotalsByDistrict(byDistrict);
    expect([...out.keys()].sort()).toEqual(["BKK-01", "BKK-02"]);
    expect(out.get("BKK-02")).toHaveLength(1);
  });

  it("deserializeBallot round-trips hex ciphertexts", () => {
    const { pk } = thresholdKeyPair(undefined, 2, 3);
    const ct = encrypt(pk, 1, randomScalar());
    const [restored] = HomomorphicTally.deserializeBallot([serializeCiphertext(ct)]);
    expect(restored.c1.equals(ct.c1)).toBe(true);
    expect(restored.c2.equals(ct.c2)).toBe(true);
  });
});

describe("ThresholdCombiner.recover", () => {
  it("recovers the plaintext sum from >= k verifiable partials", () => {
    const { pk, shares } = thresholdKeyPair(undefined, 2, 3);
    const ct = encrypt(pk, 4, randomScalar());
    const partials = shares.slice(0, 2).map((s) => partialDecrypt(s, ct.c1));
    const result = ThresholdCombiner.recover(ct, partials, 2);
    expect(result.isOk()).toBe(true);
    expect(result.unwrap()).toBe(4);
  });

  it("rejects fewer than k partials with ThresholdNotMetError", () => {
    const { pk, shares } = thresholdKeyPair(undefined, 3, 5);
    const ct = encrypt(pk, 2, randomScalar());
    const partials = shares.slice(0, 2).map((s) => partialDecrypt(s, ct.c1));
    const result = ThresholdCombiner.recover(ct, partials, 3);
    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr()).toBeInstanceOf(ThresholdNotMetError);
  });

  it("rejects duplicate trustee indices with ThresholdNotMetError", () => {
    const { pk, shares } = thresholdKeyPair(undefined, 2, 3);
    const ct = encrypt(pk, 1, randomScalar());
    const p = partialDecrypt(shares[0], ct.c1);
    const result = ThresholdCombiner.recover(ct, [p, p], 2);
    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr()).toBeInstanceOf(ThresholdNotMetError);
  });

  it("verifies DLEQ proofs when sharePublics are provided (honest → ok)", () => {
    const { pk, shares } = thresholdKeyPair(undefined, 2, 3);
    const ct = encrypt(pk, 3, randomScalar());
    const partials = shares.slice(0, 2).map((s) => partialDecrypt(s, ct.c1));
    const sharePublics = new Map<number, ECPoint>(shares.map((s) => [s.index, sharePublic(s)]));
    const result = ThresholdCombiner.recover(ct, partials, 2, { sharePublics });
    expect(result.isOk()).toBe(true);
    expect(result.unwrap()).toBe(3);
  });

  it("rejects with InvalidDleqProofError when a share public is wrong/missing", () => {
    const { pk, shares } = thresholdKeyPair(undefined, 2, 3);
    const ct = encrypt(pk, 3, randomScalar());
    const partials = shares.slice(0, 2).map((s) => partialDecrypt(s, ct.c1));
    // Provide a mismatched share public for index of shares[0] → DLEQ fails.
    const wrong = new Map<number, ECPoint>([
      [shares[0].index, sharePublic(shares[1])],
      [shares[1].index, sharePublic(shares[1])],
    ]);
    const result = ThresholdCombiner.recover(ct, partials, 2, { sharePublics: wrong });
    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr()).toBeInstanceOf(InvalidDleqProofError);
  });
});

describe("canDecrypt guard", () => {
  it("is true only when pollClosed and partials >= threshold", () => {
    expect(canDecrypt({ pollClosed: true, partialsCollected: 3, threshold: 3 })).toBe(true);
    expect(canDecrypt({ pollClosed: true, partialsCollected: 2, threshold: 3 })).toBe(false);
    expect(canDecrypt({ pollClosed: false, partialsCollected: 5, threshold: 3 })).toBe(false);
  });
});
