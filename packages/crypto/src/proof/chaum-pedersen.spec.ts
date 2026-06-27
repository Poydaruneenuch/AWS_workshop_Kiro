import { describe, expect, it } from "vitest";

import { CryptoArgumentError, MalformedProofError } from "../errors";
import { encrypt, keygen } from "../elgamal";
import {
  proofFromJson,
  proofToJson,
  prove,
  verify,
} from "./index";

const KEYS = keygen(new TextEncoder().encode("cp-unit-seed"));

describe("Chaum-Pedersen prove/verify", () => {
  it("supports allowed sets larger than two values", () => {
    const allowed = [0, 1, 2, 3];
    const ct = encrypt(KEYS.pk, 3, 99n);
    const proof = prove(KEYS.pk, ct, 3, 99n, allowed);
    expect(verify(KEYS.pk, ct, proof, allowed)).toBe(true);
  });

  it("rejects an empty allowed set when proving", () => {
    const ct = encrypt(KEYS.pk, 0, 7n);
    expect(() => prove(KEYS.pk, ct, 0, 7n, [])).toThrow(CryptoArgumentError);
  });

  it("rejects allowed sets with negative / non-integer values", () => {
    const ct = encrypt(KEYS.pk, 0, 7n);
    expect(() => prove(KEYS.pk, ct, 0, 7n, [0, -1])).toThrow(
      CryptoArgumentError,
    );
    expect(() => prove(KEYS.pk, ct, 0, 7n, [0, 1.5])).toThrow(
      CryptoArgumentError,
    );
  });

  it("rejects a claimed value not in the allowed set", () => {
    const ct = encrypt(KEYS.pk, 0, 7n);
    expect(() => prove(KEYS.pk, ct, 5, 7n, [0, 1])).toThrow(
      CryptoArgumentError,
    );
  });

  it("verify returns false on an empty allowed set", () => {
    const ct = encrypt(KEYS.pk, 0, 7n);
    const proof = prove(KEYS.pk, ct, 0, 7n, [0, 1]);
    expect(verify(KEYS.pk, ct, proof, [])).toBe(false);
  });

  it("verify returns false on arity mismatch", () => {
    const ct = encrypt(KEYS.pk, 0, 7n);
    const proof = prove(KEYS.pk, ct, 0, 7n, [0, 1]);
    expect(
      verify(KEYS.pk, ct, { challenges: [1n], responses: [1n] }, [0, 1]),
    ).toBe(false);
    expect(
      verify(
        KEYS.pk,
        ct,
        { challenges: proof.challenges, responses: [1n] },
        [0, 1],
      ),
    ).toBe(false);
  });
});

describe("Chaum-Pedersen serialization", () => {
  const allowed = [0, 1];
  const ct = encrypt(KEYS.pk, 1, 21n);
  const proof = prove(KEYS.pk, ct, 1, 21n, allowed);

  it("round-trips through JSON", () => {
    const json = proofToJson(proof);
    expect(json.challenges.every((s) => /^\d+$/.test(s))).toBe(true);
    const restored = proofFromJson(json);
    expect(verify(KEYS.pk, ct, restored, allowed)).toBe(true);
  });

  it("rejects non-array fields", () => {
    expect(() =>
      proofFromJson({ challenges: "x" as never, responses: [] }),
    ).toThrow(MalformedProofError);
  });

  it("rejects mismatched / empty arity", () => {
    expect(() =>
      proofFromJson({ challenges: ["1", "2"], responses: ["1"] }),
    ).toThrow(MalformedProofError);
    expect(() =>
      proofFromJson({ challenges: [], responses: [] }),
    ).toThrow(MalformedProofError);
  });

  it("rejects non-decimal scalars", () => {
    expect(() =>
      proofFromJson({ challenges: ["0x1"], responses: ["2"] }),
    ).toThrow(MalformedProofError);
  });

  it("rejects out-of-range scalars", () => {
    const huge =
      "115792089237316195423570985008687907852837564279074904382605163141518161494337";
    expect(() =>
      proofFromJson({ challenges: [huge], responses: ["2"] }),
    ).toThrow(MalformedProofError);
  });
});
