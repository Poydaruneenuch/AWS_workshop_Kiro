/**
 * Crypto primitives — authenticated symmetric encryption (AES-256-GCM),
 * hashing (SHA-256), keyed MAC (HMAC-SHA-256), and HKDF derivation.
 */
export {
  AES_256_KEY_BYTES,
  GCM_IV_BYTES,
  GCM_TAG_BYTES,
  generateAes256Key,
  aesGcmEncrypt,
  aesGcmDecrypt,
  type AesGcmCiphertext,
} from "./symmetric";
export {
  SHA256_BYTES,
  sha256,
  sha256Hex,
  hmacSha256,
  constantTimeEqual,
  hkdfSha256,
} from "./hash";
