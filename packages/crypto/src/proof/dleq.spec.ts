import { describe, expect, it } from "vitest";

import { CryptoArgumentError, MalformedProofError } from "../errors";
import { CURVE_ORDER, G, IDENTITY, mulG, scalarMul } from "../curve";
import { Dleq } from "./index";

describe("Dleq JSON (de)serialization", () => {
  it("round-trips a proof", () => {
    const proof = Dleq.prove(123n, G, mulG(9n));
    const json = Dleq.proofToJson(proof);
    expect(json).toEqual({
      challenge: proof.challenge.toString(10),
      response: proof.response.toString(10),
    });
    const back = Dleq.proofFromJson(json);
    expect(back.challenge).toBe(proof.challenge);
    expect(back.response).toBe(proof.response);
  });

  it("rejects missing or non-string fields", () => {
    expect(() => Dleq.proofFromJson(null as never)).toThrow(MalformedProofError);
    expect(() => Dleq.proofFromJson({} as never)).toThrow(MalformedProofError);
    expect(() =>
      Dleq.proofFromJson({ challenge: 1, response: "2" } as never),
    ).toThrow(MalformedProofError);
    expect(() =>
      Dleq.proofFromJson({ challenge: "1", response: 2 } as never),
    ).toThrow(MalformedProofError);
  });

  it("rejects non-decimal scalars", () => {
    expect(() =>
      Dleq.proofFromJson({ challenge: "0x1f", response: "2" }),
    ).toThrow(MalformedProofError);
    expect(() =>
      Dleq.proofFromJson({ challenge: "-3", response: "2" }),
    ).toThrow(MalformedProofError);
  });

  it("rejects out-of-range scalars", () => {
    expect(() =>
      Dleq.proofFromJson({ challenge: CURVE_ORDER.toString(10), response: "2" }),
    ).toThrow(MalformedProofError);
  });
});

describe("Dleq.assertUsableBasis", () => {
  it("rejects the identity point", () => {
    expect(() => Dleq.assertUsableBasis(IDENTITY, "c1")).toThrow(
      CryptoArgumentError,
    );
    expect(() => Dleq.assertUsableBasis(scalarMul(G, 0n), "c1")).toThrow(
      CryptoArgumentError,
    );
  });

  it("accepts a non-identity point", () => {
    expect(() => Dleq.assertUsableBasis(G, "c1")).not.toThrow();
  });
});

describe("Dleq verify negative cases", () => {
  it("rejects a proof against a mismatched statement", () => {
    const proof = Dleq.prove(5n, G, mulG(3n));
    // Wrong out2 (should be 5·basis2).
    const wrongOut2 = mulG(99n);
    expect(Dleq.verify(mulG(5n), G, mulG(3n), wrongOut2, proof)).toBe(false);
  });
});
