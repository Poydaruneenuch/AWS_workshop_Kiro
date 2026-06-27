/**
 * Hashing & keyed-MAC primitives — SHA-256 and HMAC-SHA-256 (Node `crypto`).
 *
 * Pure functions over `Uint8Array`. `sha256` is deterministic (same input →
 * same digest); `hmacSha256` binds a key for authentication. Comparisons of
 * secret-dependent values use {@link constantTimeEqual} to avoid timing leaks.
 */
import { createHash, createHmac, hkdfSync, timingSafeEqual } from "node:crypto";

/** SHA-256 digest length in bytes (256 bits). */
export const SHA256_BYTES = 32;

/** Computes the SHA-256 digest of `data`. Deterministic. */
export function sha256(data: Uint8Array): Uint8Array {
  return new Uint8Array(createHash("sha256").update(Buffer.from(data)).digest());
}

/** Computes the lowercase hex-encoded SHA-256 digest of `data`. */
export function sha256Hex(data: Uint8Array): string {
  return createHash("sha256").update(Buffer.from(data)).digest("hex");
}

/** Computes an HMAC-SHA-256 over `data` keyed by `key`. */
export function hmacSha256(key: Uint8Array, data: Uint8Array): Uint8Array {
  return new Uint8Array(
    createHmac("sha256", Buffer.from(key)).update(Buffer.from(data)).digest(),
  );
}

/**
 * Constant-time equality for two byte arrays. Returns `false` for length
 * mismatches without short-circuiting on content, suitable for comparing MACs
 * / auth tags.
 */
export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

/**
 * HKDF-SHA-256 key derivation. Derives `length` bytes of keying material from
 * `ikm` (input keying material) bound to `salt` + `info`. Deterministic for the
 * same inputs — used to derive stable KEK / MAC keys from a seed.
 */
export function hkdfSha256(
  ikm: Uint8Array,
  salt: Uint8Array,
  info: Uint8Array,
  length: number,
): Uint8Array {
  const derived = hkdfSync(
    "sha256",
    Buffer.from(ikm),
    Buffer.from(salt),
    Buffer.from(info),
    length,
  );
  return new Uint8Array(derived);
}
