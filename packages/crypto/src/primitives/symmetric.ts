/**
 * Authenticated symmetric encryption — AES-256-GCM (Node `crypto`).
 *
 * AES-256-GCM provides confidentiality + integrity (AEAD): tampering with the
 * ciphertext, IV, AAD, or auth tag makes decryption fail rather than returning
 * corrupted plaintext. Pure functions over `Uint8Array` — no IO, no global state.
 */
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { CiphertextIntegrityError, CryptoArgumentError } from "../errors";

/** AES-256 key length in bytes (256 bits). */
export const AES_256_KEY_BYTES = 32;
/** Recommended GCM nonce/IV length in bytes (96 bits). */
export const GCM_IV_BYTES = 12;
/** GCM authentication tag length in bytes (128 bits). */
export const GCM_TAG_BYTES = 16;

const ALGORITHM = "aes-256-gcm";

/** The components produced by {@link aesGcmEncrypt}. */
export interface AesGcmCiphertext {
  /** Random 96-bit nonce; unique per encryption under a given key. */
  readonly iv: Uint8Array;
  /** 128-bit GCM authentication tag. */
  readonly authTag: Uint8Array;
  /** Encrypted bytes (same length as the plaintext). */
  readonly ciphertext: Uint8Array;
}

/** Generates a fresh random 256-bit AES key. */
export function generateAes256Key(): Uint8Array {
  return new Uint8Array(randomBytes(AES_256_KEY_BYTES));
}

function assertKey(key: Uint8Array): void {
  if (key.length !== AES_256_KEY_BYTES) {
    throw new CryptoArgumentError(
      `AES-256-GCM key must be ${AES_256_KEY_BYTES} bytes, got ${key.length}`,
    );
  }
}

/**
 * Encrypts `plaintext` with AES-256-GCM under `key`, generating a fresh random
 * IV. Optional `aad` (additional authenticated data) is authenticated but not
 * encrypted. Returns the IV, auth tag, and ciphertext separately.
 */
export function aesGcmEncrypt(
  key: Uint8Array,
  plaintext: Uint8Array,
  aad?: Uint8Array,
): AesGcmCiphertext {
  assertKey(key);

  const iv = randomBytes(GCM_IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, {
    authTagLength: GCM_TAG_BYTES,
  });
  if (aad && aad.length > 0) {
    cipher.setAAD(Buffer.from(aad));
  }

  const ciphertext = Buffer.concat([
    cipher.update(Buffer.from(plaintext)),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return {
    iv: new Uint8Array(iv),
    authTag: new Uint8Array(authTag),
    ciphertext: new Uint8Array(ciphertext),
  };
}

/**
 * Decrypts an AES-256-GCM ciphertext. Verifies the auth tag (and `aad` when
 * supplied) before returning plaintext; throws {@link CiphertextIntegrityError}
 * on any tampering or truncation. Never returns corrupted plaintext.
 */
export function aesGcmDecrypt(
  key: Uint8Array,
  parts: AesGcmCiphertext,
  aad?: Uint8Array,
): Uint8Array {
  assertKey(key);
  if (parts.iv.length !== GCM_IV_BYTES) {
    throw new CryptoArgumentError(
      `GCM IV must be ${GCM_IV_BYTES} bytes, got ${parts.iv.length}`,
    );
  }
  if (parts.authTag.length !== GCM_TAG_BYTES) {
    throw new CryptoArgumentError(
      `GCM auth tag must be ${GCM_TAG_BYTES} bytes, got ${parts.authTag.length}`,
    );
  }

  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(parts.iv), {
    authTagLength: GCM_TAG_BYTES,
  });
  decipher.setAuthTag(Buffer.from(parts.authTag));
  if (aad && aad.length > 0) {
    decipher.setAAD(Buffer.from(aad));
  }

  try {
    const plaintext = Buffer.concat([
      decipher.update(Buffer.from(parts.ciphertext)),
      decipher.final(),
    ]);
    return new Uint8Array(plaintext);
  } catch (cause) {
    // GCM tag mismatch (tampered/truncated input) surfaces here as a generic
    // error — normalize to a typed integrity error without leaking details.
    throw new CiphertextIntegrityError(
      "AES-256-GCM authentication failed (tampered or truncated ciphertext)",
      cause,
    );
  }
}
