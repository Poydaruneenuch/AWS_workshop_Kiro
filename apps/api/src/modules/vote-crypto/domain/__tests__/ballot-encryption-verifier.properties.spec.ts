import { describe, it, expect } from "vitest";
import fc from "fast-check";
import {
  keygen,
  encrypt,
  prove,
  randomScalar,
  serializeCiphertext,
  serializePublicKey,
  proofToJson,
} from "@election/crypto";

import { BallotEncryptionVerifier } from "../services/ballot-encryption-verifier";
import { InvalidBallotProofError, MalformedCiphertextError } from "../errors";

/**
 * P-VC4 (domain boundary) — proof soundness & completeness for the pure
 * `BallotEncryptionVerifier`. Fixtures are built with the real `@election/crypto`
 * primitives (Wave 1).
 *
 *   completeness: ciphertext from a valid ballot + correct proof ⇒ ok
 *   soundness   : tampered / mismatched proof ⇒ err (fail-closed)
 *   robustness  : malformed ciphertext/proof ⇒ err(MalformedCiphertextError)
 *
 * Crypto ops are heavy → 100 runs (correctness.md).
 */

const ALLOWED = [0, 1] as const;
const { pk } = keygen(new TextEncoder().encode("vote-crypto-domain-test-key"));
const PK_HEX = serializePublicKey(pk);

describe("P-VC4: BallotEncryptionVerifier completeness", () => {
  it("accepts a correctly-proven ciphertext for any allowed value", () => {
    fc.assert(
      fc.property(fc.constantFrom(0, 1), (m) => {
        const r = randomScalar();
        const ct = encrypt(pk, m, r);
        const proof = prove(pk, ct, m, r, [...ALLOWED]);
        const result = BallotEncryptionVerifier.verify({
          ciphertext: serializeCiphertext(ct),
          proof: proofToJson(proof),
          publicKeyHex: PK_HEX,
          allowed: [...ALLOWED],
        });
        expect(result.isOk()).toBe(true);
      }),
      { numRuns: 100 },
    );
  });
});

describe("P-VC4: BallotEncryptionVerifier soundness (fail-closed)", () => {
  it("rejects a proof verified against a DIFFERENT ciphertext", () => {
    fc.assert(
      fc.property(fc.constantFrom(0, 1), (m) => {
        const other = m === 0 ? 1 : 0;
        const r1 = randomScalar();
        const r2 = randomScalar();
        const ct = encrypt(pk, m, r1);
        const proofForCt = prove(pk, ct, m, r1, [...ALLOWED]);
        const otherCt = encrypt(pk, other, r2);

        // Valid proof, but bound to `ct` — verifying it against `otherCt` must fail.
        const result = BallotEncryptionVerifier.verify({
          ciphertext: serializeCiphertext(otherCt),
          proof: proofToJson(proofForCt),
          publicKeyHex: PK_HEX,
          allowed: [...ALLOWED],
        });
        expect(result.isErr()).toBe(true);
        expect(result.unwrapErr()).toBeInstanceOf(InvalidBallotProofError);
      }),
      { numRuns: 100 },
    );
  });

  it("rejects a tampered proof scalar", () => {
    const r = randomScalar();
    const ct = encrypt(pk, 1, r);
    const proof = proofToJson(prove(pk, ct, 1, r, [...ALLOWED]));
    const tampered = { challenges: [...proof.challenges], responses: [...proof.responses] };
    tampered.responses[0] = (BigInt(tampered.responses[0]) + 1n).toString(10);

    const result = BallotEncryptionVerifier.verify({
      ciphertext: serializeCiphertext(ct),
      proof: tampered,
      publicKeyHex: PK_HEX,
      allowed: [...ALLOWED],
    });
    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr()).toBeInstanceOf(InvalidBallotProofError);
  });
});

describe("P-VC4: BallotEncryptionVerifier robustness", () => {
  it("returns MalformedCiphertextError for an off-curve / undecodable ciphertext", () => {
    const r = randomScalar();
    const ct = encrypt(pk, 1, r);
    const proof = proofToJson(prove(pk, ct, 1, r, [...ALLOWED]));
    const result = BallotEncryptionVerifier.verify({
      ciphertext: { c1: "zz", c2: serializeCiphertext(ct).c2 },
      proof,
      publicKeyHex: PK_HEX,
      allowed: [...ALLOWED],
    });
    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr()).toBeInstanceOf(MalformedCiphertextError);
  });

  it("returns MalformedCiphertextError for a malformed proof envelope", () => {
    const r = randomScalar();
    const ct = encrypt(pk, 1, r);
    const result = BallotEncryptionVerifier.verify({
      ciphertext: serializeCiphertext(ct),
      proof: { challenges: ["not-a-number"], responses: ["1"] },
      publicKeyHex: PK_HEX,
      allowed: [...ALLOWED],
    });
    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr()).toBeInstanceOf(MalformedCiphertextError);
  });

  it("rejects an empty allowed set with InvalidBallotProofError", () => {
    const r = randomScalar();
    const ct = encrypt(pk, 1, r);
    const proof = proofToJson(prove(pk, ct, 1, r, [...ALLOWED]));
    const result = BallotEncryptionVerifier.verify({
      ciphertext: serializeCiphertext(ct),
      proof,
      publicKeyHex: PK_HEX,
      allowed: [],
    });
    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr()).toBeInstanceOf(InvalidBallotProofError);
  });
});
