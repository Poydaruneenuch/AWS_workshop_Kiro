/**
 * OIDC/OAuth Passport strategy for Digital ID (ThaiD / NDID)
 * (core/infrastructure/auth).
 *
 * Voters authenticate through the national Digital ID OIDC provider. This
 * strategy drives the Authorization-Code flow; on success it maps the verified
 * OIDC profile to a {@link SessionUser} that the identity-auth unit exchanges
 * for an internal session JWT (issued via {@link JwtService}).
 *
 * Issuer/client configuration comes from `@election/config` (OIDC_ISSUER_URL,
 * OIDC_CLIENT_ID, ...) with the client secret sourced from the SecretsProvider.
 * The detailed callback/token-exchange endpoints live in the identity-auth unit
 * (api-spec.md); foundation provides this reusable strategy + convention.
 */
import { Injectable } from "@nestjs/common";
import { PassportStrategy } from "@nestjs/passport";
import { Strategy, type Profile, type VerifyCallback } from "passport-openidconnect";

import { Role } from "../../domain";
import type { SessionUser } from "./session-user";

/** Configuration required to construct the {@link OidcStrategy}. */
export interface OidcStrategyConfig {
  /** OIDC issuer URL (OIDC_ISSUER_URL). */
  readonly issuer: string;
  /** Authorization endpoint. */
  readonly authorizationURL: string;
  /** Token endpoint. */
  readonly tokenURL: string;
  /** UserInfo endpoint. */
  readonly userInfoURL: string;
  /** Registered client id (OIDC_CLIENT_ID). */
  readonly clientID: string;
  /** Client secret (sourced from the SecretsProvider — never committed). */
  readonly clientSecret: string;
  /** Redirect/callback URL registered with the provider. */
  readonly callbackURL: string;
  /** Requested scopes (default "openid profile"). */
  readonly scope?: string;
}

/** Strategy name registered with Passport (`@UseGuards(AuthGuard("oidc"))`). */
export const OIDC_STRATEGY_NAME = "oidc";

@Injectable()
export class OidcStrategy extends PassportStrategy(Strategy, OIDC_STRATEGY_NAME) {
  constructor(config: OidcStrategyConfig) {
    super({
      issuer: config.issuer,
      authorizationURL: config.authorizationURL,
      tokenURL: config.tokenURL,
      userInfoURL: config.userInfoURL,
      clientID: config.clientID,
      clientSecret: config.clientSecret,
      callbackURL: config.callbackURL,
      scope: config.scope ?? "openid profile",
    });
  }

  /**
   * Map a verified OIDC profile to a {@link SessionUser}. Voters default to the
   * VOTER role; staff/observer role assignment (from UserAccount) is layered in
   * by the identity-auth unit. The `sub` is the stable OIDC subject id.
   */
  validate(_issuer: string, profile: Profile, done: VerifyCallback): void {
    const subject = profile.id ?? profile.username;
    if (subject === undefined || subject.length === 0) {
      done(new Error("OIDC profile is missing a subject identifier"));
      return;
    }
    const user: SessionUser = { sub: subject, role: Role.VOTER };
    done(null, user);
  }
}
