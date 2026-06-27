/**
 * OIDC client settings the {@link AuthFlowController} needs to build the
 * Authorization Code + PKCE redirect for `POST /api/v1/auth/identity/start`
 * (api-spec.md). Bound at the composition root (the identity-auth NestJS
 * module) via {@link IDENTITY_AUTH_OIDC_CONFIG}.
 *
 * This is interface configuration only (how to assemble the provider redirect),
 * distinct from the foundation OidcStrategy used to validate inbound logins.
 */

/** Settings used to assemble the provider authorization-redirect URL. */
export interface IdentityAuthOidcConfig {
  /** Provider authorization endpoint, e.g. `https://ndid.example/oauth2/authorize`. */
  readonly authorizationEndpoint: string;
  /** Registered OIDC client id. */
  readonly clientId: string;
  /** Default redirect URI registered for the client. */
  readonly redirectUri: string;
  /** OAuth scopes requested (default `openid`). */
  readonly scope?: string;
}

/** DI token bound to an {@link IdentityAuthOidcConfig}. */
export const IDENTITY_AUTH_OIDC_CONFIG = Symbol("IDENTITY_AUTH_OIDC_CONFIG");

/** Safe dev/test default so the controller is usable without explicit config. */
export const DEFAULT_IDENTITY_AUTH_OIDC_CONFIG: IdentityAuthOidcConfig = {
  authorizationEndpoint: "https://digital-id.local/oauth2/authorize",
  clientId: "online-election-system",
  redirectUri: "https://app.local/auth/callback",
  scope: "openid",
};
