/**
 * CryptoService port — encryption / signing scaffolding (implemented by a KMS
 * adapter, task 9.x; D3-15: encryption at rest + in transit + KMS). Deep E2E
 * ballot crypto lives in the vote-crypto unit.
 *
 * Pure TypeScript — no framework / IO imports. Adapters throw
 * `DependencyUnavailableError` when KMS is unavailable.
 */

/** Symmetric/asymmetric crypto operations backed by a managed key store (KMS). */
export interface CryptoService {
  /** Encrypts plaintext, optionally under a specific key id. */
  encrypt(plaintext: Uint8Array, keyId?: string): Promise<Uint8Array>;
  /** Decrypts ciphertext, optionally under a specific key id. */
  decrypt(ciphertext: Uint8Array, keyId?: string): Promise<Uint8Array>;
  /** Produces a signature over `payload`, optionally under a specific key id. */
  sign(payload: Uint8Array, keyId?: string): Promise<Uint8Array>;
  /** Verifies a signature over `payload`. */
  verify(payload: Uint8Array, signature: Uint8Array, keyId?: string): Promise<boolean>;
}
