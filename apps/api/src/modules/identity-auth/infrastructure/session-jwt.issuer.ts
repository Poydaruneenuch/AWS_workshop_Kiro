/**
 * SessionJwtIssuer — {@link SessionIssuerPort} implementation that mints the
 * internal session credential after authentication completes
 * (modules/identity-auth/infrastructure).
 *
 * Thin wrapper over the foundation {@link JwtService} (core/infrastructure/auth):
 * it issues a short-lived (~15 min) Bearer JWT carrying the `sub` and `role`
 * claims and **no refresh token** (components.md) — re-authentication runs the
 * full OIDC + OTP flow again. The signing key is sourced by the JwtService from
 * the foundation SecretsProvider / KMS; this adapter never touches key material.
 *
 * Outbound adapter — framework / IO is allowed here; the application layer
 * depends only on {@link SessionIssuerPort}.
 */
import type {
  IssueSessionRequest,
  IssuedSession,
  SessionIssuerPort,
} from "../application/ports";
import { JwtService } from "../../../core/infrastructure/auth/jwt.service";

/** Default session lifetime: 15 minutes (no refresh). */
const DEFAULT_SESSION_TTL_SECONDS = 15 * 60;

/** Construction options for {@link SessionJwtIssuer}. */
export interface SessionJwtIssuerOptions {
  /** Session token lifetime in seconds (defaults to 900s = 15 min). */
  readonly expiresInSeconds?: number;
}

export class SessionJwtIssuer implements SessionIssuerPort {
  private readonly expiresInSeconds: number;

  constructor(
    private readonly jwtService: JwtService,
    options: SessionJwtIssuerOptions = {},
  ) {
    this.expiresInSeconds = options.expiresInSeconds ?? DEFAULT_SESSION_TTL_SECONDS;
  }

  async issueSession(request: IssueSessionRequest): Promise<IssuedSession> {
    const accessToken = await this.jwtService.issue(
      { sub: request.sub, role: request.role },
      { expiresInSeconds: this.expiresInSeconds },
    );
    return { accessToken, expiresIn: this.expiresInSeconds };
  }
}
