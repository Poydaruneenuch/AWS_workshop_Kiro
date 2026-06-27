/**
 * Dependency-injection tokens for the identity-auth infrastructure
 * (modules/identity-auth/infrastructure).
 *
 * Application / interface code depends on these symbols rather than the concrete
 * adapter classes, so the composition root (the identity-auth NestJS module,
 * Phase 4) can bind implementations while preserving the Clean Architecture
 * dependency rule. The unit-local ports themselves live in
 * `modules/identity-auth/application/ports` (pure TypeScript); their adapters
 * live here in infrastructure (framework / IO allowed).
 */

/** Token bound to an `OtpStatePort` implementation ({@link RedisOtpStateAdapter}). */
export const OTP_STATE_PORT = Symbol("IDENTITY_AUTH_OTP_STATE_PORT");

/** Token bound to a `LockoutStatePort` implementation ({@link RedisLockoutStateAdapter}). */
export const LOCKOUT_STATE_PORT = Symbol("IDENTITY_AUTH_LOCKOUT_STATE_PORT");

/** Token bound to a `SessionIssuerPort` implementation ({@link SessionJwtIssuer}). */
export const SESSION_ISSUER_PORT = Symbol("IDENTITY_AUTH_SESSION_ISSUER_PORT");

/**
 * Token bound to the `DigitalIdPort` ACL implementation
 * ({@link NdidDigitalIdAdapter}). In dev/test the adapter delegates to the
 * foundation `InMemoryDigitalId`; in production it wraps a real ThaiD/NDID
 * OIDC client.
 */
export const DIGITAL_ID_PORT = Symbol("IDENTITY_AUTH_DIGITAL_ID_PORT");
