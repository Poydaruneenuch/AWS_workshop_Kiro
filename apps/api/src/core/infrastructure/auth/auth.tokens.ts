/**
 * Dependency-injection tokens for the auth infrastructure (core/infrastructure/auth).
 *
 * Application / interface code depends on these symbols rather than the concrete
 * classes so the composition root (AuthModule) can bind implementations while
 * preserving the Clean Architecture dependency rule.
 */

/** Token bound to the {@link JwtService} (issues/verifies internal session JWTs). */
export const JWT_SERVICE = Symbol("JWT_SERVICE");

/** Token bound to the {@link JwtServiceConfig} used to build the JwtService. */
export const JWT_OPTIONS = Symbol("JWT_OPTIONS");

/**
 * Token bound to the SecretsProvider used to fetch the JWT signing key.
 * Bound to `null` when a static signing key is supplied instead.
 */
export const SECRETS_PROVIDER = Symbol("AUTH_SECRETS_PROVIDER");

/** Token bound to the {@link OidcStrategyConfig} (ThaiD/NDID OIDC issuer). */
export const OIDC_STRATEGY_CONFIG = Symbol("OIDC_STRATEGY_CONFIG");
