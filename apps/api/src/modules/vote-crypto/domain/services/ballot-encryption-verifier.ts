/**
 * BallotEncryptionVerifier — pure domain service that verifies a single
 * encrypted ballot component is well-formed BEFORE it may be appended to the
 * log (verify-before-append, fail-closed — P-VC4).
 *
 * It deserializes the ciphertext + public key + proof (translating the
 * `@election/crypto` package errors into the domain `MalformedCiphertextError`)
 * then runs the disjunctive Chaum-Pedersen `verify`. A `false` (or any decode
 * failure) becomes an `err` — the verifier never sees plaintext and never lets
 * an unproven ciphertext through.
 *
 * Pure TypeScript — no framework / IO imports. Imports only the pure ballot
 * primitives from `@election/crypto`.
 */
import {
  type CiphertextHex,
  type DisjunctiveProofJson,
  deserializeCiphertext,
  deserializePublicKey,
  proofFromJson,
  verify as verifyProof,
  MalformedCiphertextError as CryptoMalformedCiphertextError,
  MalformedProofError as CryptoMalformedProofError,
} from "@election/crypto";

import { Result, ok, err } from "../../../../core/domain";
import { AppError } from "../../../../core/domain";

import { InvalidBallotProofError, MalformedCiphertextError } from "../errors";

/** One ballot component to verify: ciphertext + its NIZK + the allowed set. */
export interface BallotEncryptionVerifyInput {
  /** Serialized ElGamal ciphertext (`{ c1, c2 }` compressed-hex). */
  readonly ciphertext: CiphertextHex;
  /** Serialized disjunctive Chaum-Pedersen proof. */
  readonly proof: DisjunctiveProofJson;
  /** Election public key (compressed-hex point). */
  readonly publicKeyHex: string;
  /** Allowed plaintext set the proof must cover (e.g. `[0, 1]`). */
  readonly allowed: readonly number[];
}

/** Pure verifier for encrypted-ballot well-formedness (P-VC4). */
export const BallotEncryptionVerifier = {
  /**
   * Verifies that `ciphertext` is proven (by `proof`) to encode a value in
   * `allowed` under `publicKeyHex`. Returns:
   *   - `ok(void)`                         when the proof verifies;
   *   - `err(MalformedCiphertextError)`    when ciphertext/key/proof fail to decode;
   *   - `err(InvalidBallotProofError)`     when the proof decodes but verification
   *                                        returns false (fail-closed).
   */
  verify(input: BallotEncryptionVerifyInput): Result<void, AppError> {
    if (!Array.isArray(input.allowed) || input.allowed.length === 0) {
      return err(new InvalidBallotProofError("allowed set ของบัตรต้องไม่ว่าง"));
    }

    let pk;
    let ct;
    let proof;
    try {
      pk = deserializePublicKey(input.publicKeyHex);
      ct = deserializeCiphertext(input.ciphertext);
      proof = proofFromJson(input.proof);
    } catch (cause) {
      if (cause instanceof CryptoMalformedCiphertextError) {
        return err(new MalformedCiphertextError(undefined, { cause }));
      }
      if (cause instanceof CryptoMalformedProofError) {
        return err(new MalformedCiphertextError("รูปแบบ proof ไม่ถูกต้อง", { cause }));
      }
      return err(new MalformedCiphertextError(undefined, { cause }));
    }

    const valid = verifyProof(pk, ct, proof, input.allowed);
    if (!valid) {
      return err(new InvalidBallotProofError());
    }
    return ok(undefined);
  },
} as const;
