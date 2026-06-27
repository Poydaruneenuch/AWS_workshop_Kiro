/**
 * Local error types for `@election/crypto`.
 *
 * This package is pure (no framework / IO) and must stay independent of the
 * `apps/api` domain `AppError` hierarchy. Infrastructure adapters (e.g. the KMS
 * adapter in `core/infrastructure/crypto`) translate these into the domain's
 * `DependencyUnavailableError` where appropriate.
 */

/** Base error for all crypto operations in this package. */
export class CryptoError extends Error {
  /** Optional underlying cause for diagnostics. */
  override readonly cause?: unknown;

  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = new.target.name;
    this.cause = cause;
    // Restore prototype chain for instanceof checks across transpilation targets.
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * Authenticated decryption failed: the GCM auth tag did not validate, or the
 * ciphertext / envelope was truncated or tampered with. Never leaks plaintext.
 */
export class CiphertextIntegrityError extends CryptoError {
  constructor(message = "Ciphertext integrity check failed", cause?: unknown) {
    super(message, cause);
  }
}

/** A serialized envelope was malformed (bad magic, version, or length fields). */
export class MalformedEnvelopeError extends CryptoError {
  constructor(message = "Malformed crypto envelope", cause?: unknown) {
    super(message, cause);
  }
}

/** A crypto operation was invoked with invalid arguments (e.g. wrong key size). */
export class CryptoArgumentError extends CryptoError {
  constructor(message = "Invalid crypto argument", cause?: unknown) {
    super(message, cause);
  }
}

/**
 * A capability required for the requested operation is not configured — e.g.
 * `sign`/`verify` invoked without a {@link MacKeyProvider}. Used to keep the
 * KMS adapter honest as scaffolding (MAC/signing lands in the vote-crypto unit).
 */
export class CryptoConfigurationError extends CryptoError {
  constructor(message = "Crypto capability not configured", cause?: unknown) {
    super(message, cause);
  }
}

/**
 * Brute-force discrete-log recovery failed: the decrypted group element does
 * not correspond to any plaintext within the searched range. Indicates a
 * malformed ciphertext, the wrong secret key, or a tally that overflowed the
 * configured `maxVotes` bound. Never leaks plaintext.
 */
export class DiscreteLogError extends CryptoError {
  constructor(
    message = "Discrete log not found within the allowed range",
    cause?: unknown,
  ) {
    super(message, cause);
  }
}

/**
 * A serialized ElGamal ciphertext was malformed — a point failed to decode, was
 * not on the curve, or a required component was missing.
 */
export class MalformedCiphertextError extends CryptoError {
  constructor(message = "Malformed ElGamal ciphertext", cause?: unknown) {
    super(message, cause);
  }
}

/**
 * A serialized NIZK proof was structurally malformed — wrong arity, a scalar /
 * point failed to decode, or a field was missing. Distinct from a proof that
 * decodes cleanly but fails verification (which surfaces as `verify === false`).
 */
export class MalformedProofError extends CryptoError {
  constructor(message = "Malformed Chaum-Pedersen proof", cause?: unknown) {
    super(message, cause);
  }
}

/**
 * A threshold-decryption operation could not proceed because the supplied
 * partial decryptions did not satisfy the `k`-of-`n` threshold — fewer than
 * `k` distinct trustee indices were provided, or a duplicate index was seen.
 * Fail-closed: the system never reconstructs the secret below threshold.
 */
export class ThresholdError extends CryptoError {
  constructor(
    message = "Insufficient partial decryptions to meet the threshold",
    cause?: unknown,
  ) {
    super(message, cause);
  }
}
