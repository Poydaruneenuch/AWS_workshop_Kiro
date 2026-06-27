/**
 * Chaum-Pedersen NIZKs (Fiat-Shamir):
 *   - disjunctive (OR): prove/verify an ElGamal ciphertext encrypts a value in
 *     an allowed set, plus JSON (de)serialization.
 *   - DLEQ (equality of discrete logs): `Dleq.prove/verify` for verifiable
 *     threshold partial decryption, plus JSON (de)serialization.
 */
export {
  prove,
  verify,
  proofToJson,
  proofFromJson,
  type DisjunctiveProof,
  type DisjunctiveProofJson,
} from "./chaum-pedersen";

export { Dleq, type DleqProof, type DleqProofJson } from "./dleq";
