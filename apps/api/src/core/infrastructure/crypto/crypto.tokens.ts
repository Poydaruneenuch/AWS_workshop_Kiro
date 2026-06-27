/**
 * Dependency-injection tokens for the crypto infrastructure
 * (core/infrastructure/crypto).
 *
 * Application / interface code depends on the abstract `CryptoService` port via
 * {@link CRYPTO_SERVICE} only — never on the concrete envelope service or the
 * KMS / local key providers — preserving the Clean Architecture dependency rule.
 */

/** Token bound to a `CryptoService` implementation (EnvelopeCryptoService). */
export const CRYPTO_SERVICE = Symbol("CRYPTO_SERVICE");

/** Token bound to the underlying `KeyProvider` (KmsKeyProvider or LocalKmsAdapter). */
export const KEY_PROVIDER = Symbol("KEY_PROVIDER");
