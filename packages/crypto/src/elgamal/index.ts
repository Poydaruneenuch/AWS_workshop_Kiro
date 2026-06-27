/**
 * Exponential ElGamal over secp256k1 — keygen, encrypt/decrypt, homomorphic
 * combination, and hex (de)serialization.
 */
export {
  DEFAULT_MAX_VOTES,
  keygen,
  encrypt,
  decrypt,
  combineHomomorphic,
  serializeCiphertext,
  deserializeCiphertext,
  serializePublicKey,
  deserializePublicKey,
  type ElGamalKeyPair,
  type Ciphertext,
  type CiphertextHex,
} from "./elgamal";
