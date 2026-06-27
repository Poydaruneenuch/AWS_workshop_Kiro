/**
 * Key-provider abstractions for envelope encryption.
 *
 * Envelope encryption: bulk data is encrypted with a fresh per-message *data
 * key*; the data key itself is wrapped (encrypted) under a long-lived *key
 * encryption key* (KEK) held by a managed key store. Only the wrapped data key
 * travels with the ciphertext — the KEK never leaves the provider.
 *
 * Concrete providers:
 *   - `LocalKeyProvider`  (this package) — deterministic in-memory KEK, offline.
 *   - `KmsKeyProvider`    (apps/api infra) — AWS KMS GenerateDataKey / Decrypt.
 *
 * Pure interfaces — no framework / IO imports.
 */

/** A freshly generated data key in both plaintext and KEK-wrapped form. */
export interface DataKey {
  /**
   * The raw 256-bit data key, used immediately for AES-256-GCM then discarded.
   * Never persisted alongside ciphertext.
   */
  readonly plaintext: Uint8Array;
  /**
   * The data key wrapped (encrypted) under the KEK. Safe to store / transmit
   * with the ciphertext; unwrapped later via {@link KeyProvider.decryptDataKey}.
   */
  readonly encrypted: Uint8Array;
}

/** Generates and unwraps data keys under a KEK (the KMS envelope contract). */
export interface KeyProvider {
  /**
   * Generates a fresh 256-bit data key and returns it plaintext + wrapped under
   * the KEK identified by `keyId` (provider default when omitted).
   */
  generateDataKey(keyId?: string): Promise<DataKey>;
  /**
   * Unwraps a previously generated data key (the `encrypted` form) under the KEK
   * identified by `keyId`.
   */
  decryptDataKey(encrypted: Uint8Array, keyId?: string): Promise<Uint8Array>;
}

/**
 * Supplies a stable MAC/signing key for HMAC-based `sign`/`verify`. Optional
 * capability: providers that cannot offer one (e.g. the KMS scaffolding) simply
 * do not implement it, and `EnvelopeCryptoService.sign` reports it clearly.
 */
export interface MacKeyProvider {
  /** Returns a stable MAC key for the given `keyId` (provider default when omitted). */
  getMacKey(keyId?: string): Promise<Uint8Array>;
}

/** Runtime check for the optional {@link MacKeyProvider} capability. */
export function isMacKeyProvider(
  value: KeyProvider | MacKeyProvider,
): value is MacKeyProvider {
  return typeof (value as MacKeyProvider).getMacKey === "function";
}
