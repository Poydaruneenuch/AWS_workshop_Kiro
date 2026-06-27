import { describe, expect, it } from "vitest";

import {
  CryptoArgumentError,
  DiscreteLogError,
  MalformedCiphertextError,
} from "../errors";
import {
  combineHomomorphic,
  decrypt,
  deserializeCiphertext,
  deserializePublicKey,
  encrypt,
  keygen,
  serializeCiphertext,
  serializePublicKey,
} from "./index";

const seed = new TextEncoder().encode("elgamal-unit-seed");

describe("ElGamal keygen", () => {
  it("is deterministic for a given seed", () => {
    const a = keygen(seed);
    const b = keygen(seed);
    expect(a.sk).toBe(b.sk);
    expect(a.pk.equals(b.pk)).toBe(true);
  });

  it("produces a random keypair when no seed is given", () => {
    const a = keygen();
    const b = keygen();
    expect(a.sk).not.toBe(b.sk);
    expect(a.pk.equals(b.pk)).toBe(false);
  });
});

describe("ElGamal encrypt/decrypt", () => {
  const { pk, sk } = keygen(seed);

  it("round-trips a zero vote", () => {
    expect(decrypt(sk, encrypt(pk, 0, 42n))).toBe(0);
  });

  it("rejects non-integer / negative messages", () => {
    expect(() => encrypt(pk, -1, 7n)).toThrow(CryptoArgumentError);
    expect(() => encrypt(pk, 1.5, 7n)).toThrow(CryptoArgumentError);
  });

  it("rejects zero randomness", () => {
    expect(() => encrypt(pk, 1, 0n)).toThrow(CryptoArgumentError);
  });

  it("throws when the plaintext exceeds the search bound", () => {
    const ct = encrypt(pk, 50, 9n);
    expect(() => decrypt(sk, ct, 10)).toThrow(DiscreteLogError);
  });

  it("combineHomomorphic of an empty list decrypts to 0", () => {
    expect(decrypt(sk, combineHomomorphic([]))).toBe(0);
  });

  it("combines several ciphertexts additively", () => {
    const cts = [encrypt(pk, 1, 3n), encrypt(pk, 1, 5n), encrypt(pk, 1, 7n)];
    expect(decrypt(sk, combineHomomorphic(cts))).toBe(3);
  });
});

describe("ElGamal serialization", () => {
  const { pk, sk } = keygen(seed);

  it("round-trips a ciphertext through hex", () => {
    const ct = encrypt(pk, 2, 11n);
    const back = deserializeCiphertext(serializeCiphertext(ct));
    expect(decrypt(sk, back)).toBe(2);
  });

  it("round-trips a public key through hex", () => {
    expect(deserializePublicKey(serializePublicKey(pk)).equals(pk)).toBe(true);
  });

  it("rejects malformed ciphertext hex", () => {
    expect(() =>
      deserializeCiphertext({ c1: "not-a-point", c2: "00" }),
    ).toThrow(MalformedCiphertextError);
  });

  it("rejects a malformed public key hex", () => {
    expect(() => deserializePublicKey("zz")).toThrow(MalformedCiphertextError);
  });
});
