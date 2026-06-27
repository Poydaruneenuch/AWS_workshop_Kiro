/**
 * @election/crypto — crypto primitives + envelope `CryptoService` + KEK
 * provider scaffolding.
 *
 * Provides:
 *   - primitives: AES-256-GCM (authenticated symmetric encryption), SHA-256,
 *     HMAC-SHA-256, HKDF, constant-time comparison
 *   - `EnvelopeCryptoService` — the `@election/shared-types` `CryptoService`
 *     port implemented with envelope encryption (data key wrapped by a KEK)
 *   - `KeyProvider` / `MacKeyProvider` contracts (KMS envelope abstraction)
 *   - `LocalKeyProvider` — deterministic in-memory KEK for offline dev/test
 *   - exponential ElGamal, disjunctive Chaum-Pedersen NIZK, and Merkle /
 *     hash-chain log primitives for the vote-crypto unit
 *
 * Security-critical package (coverage target ≥ 95%).
 *
 * LAYERING: this package performs cryptographic work. The envelope
 * `CryptoService` (KEK/KMS) side is an infrastructure concern and MUST be used
 * only by infrastructure adapters (e.g. `core/infrastructure/crypto`). The
 * ballot primitives (ElGamal / Chaum-Pedersen / Merkle / hash chain) are pure,
 * dependency-free computation, so the vote-crypto domain may import them
 * directly without breaching the Dependency Rule; they are otherwise consumed
 * by infrastructure adapters and the web client. Domain/application never reach
 * for the framework/IO-bound `CryptoService` — that stays behind its port.
 *
 * SCOPE: foundation crypto primitives plus the ballot-level building blocks for
 * the vote-crypto unit — exponential (additively-homomorphic) ElGamal,
 * disjunctive Chaum-Pedersen NIZKs, and the append-only log primitives (SHA-256
 * Merkle tree + hash chain). Threshold decryption composes on top of ElGamal at
 * counting time. These remain pure, isomorphic computation (client + server).
 */
export const CRYPTO_PACKAGE = "@election/crypto" as const;

export * from "./errors";
export * from "./primitives";
export * from "./envelope";
export * from "./curve";
export * from "./elgamal";
export * from "./proof";
export * from "./threshold";
export * from "./log";
export { createLocalCryptoService } from "./factory";
