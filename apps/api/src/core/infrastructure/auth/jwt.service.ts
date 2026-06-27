/**
 * JwtService — issues and verifies the system's **internal session JWT**
 * (core/infrastructure/auth).
 *
 * After a voter authenticates through OIDC (ThaiD/NDID) — or an EC_ADMIN /
 * OBSERVER signs in — the identity flow mints a short-lived internal JWT that
 * downstream requests present as `Authorization: Bearer <token>`. This service
 * is the single place that signs and validates those tokens.
 *
 * The signing key is sourced at runtime from the {@link SecretsProvider}
 * (AWS Secrets Manager / Parameter Store) — never hard-coded — and cached after
 * first retrieval. A static key may be injected for tests. Outbound adapter:
 * framework/IO is allowed here; the domain/application layers stay pure.
 */
import jwt from "jsonwebtoken";
import type { SecretsProvider } from "@election/config";

import { isRole, UnauthorizedError } from "../../domain";
import type { SessionUser } from "./session-user";

/** Configuration for {@link JwtService}. */
export interface JwtServiceConfig {
  /** Signing algorithm (HMAC by default — symmetric key from Secrets Manager). */
  readonly algorithm?: jwt.Algorithm;
  /** Default token lifetime in seconds (default 3600 = 1h). */
  readonly expiresInSeconds?: number;
  /** Expected/issued `iss` claim. */
  readonly issuer?: string;
  /** Expected/issued `aud` claim. */
  readonly audience?: string;
  /**
   * Name of the secret holding the signing key in the SecretsProvider
   * (default "JWT_SIGNING_KEY"). Ignored when {@link signingKey} is set.
   */
  readonly signingKeySecretName?: string;
  /**
   * Static signing key (tests / local only). When provided, the SecretsProvider
   * is not consulted. Never commit a real key here.
   */
  readonly signingKey?: string;
}

/** Options for {@link JwtService.issue}. */
export interface IssueTokenOptions {
  /** Override the default token lifetime for this token (seconds). */
  readonly expiresInSeconds?: number;
}

const DEFAULT_ALGORITHM: jwt.Algorithm = "HS256";
const DEFAULT_EXPIRES_IN_SECONDS = 3600;
const DEFAULT_SIGNING_KEY_SECRET = "JWT_SIGNING_KEY";

export class JwtService {
  private cachedKey: string | undefined;

  constructor(
    private readonly config: JwtServiceConfig = {},
    private readonly secrets?: SecretsProvider,
  ) {}

  /**
   * Issue a signed internal session JWT for the given principal. The `sub`
   * claim carries the OIDC subject and a custom `role` claim carries the RBAC
   * role enforced by {@link RolesGuard}.
   */
  async issue(user: SessionUser, options: IssueTokenOptions = {}): Promise<string> {
    const key = await this.resolveSigningKey();
    return jwt.sign({ role: user.role }, key, {
      subject: user.sub,
      algorithm: this.config.algorithm ?? DEFAULT_ALGORITHM,
      expiresIn:
        options.expiresInSeconds ??
        this.config.expiresInSeconds ??
        DEFAULT_EXPIRES_IN_SECONDS,
      ...(this.config.issuer === undefined ? {} : { issuer: this.config.issuer }),
      ...(this.config.audience === undefined ? {} : { audience: this.config.audience }),
    });
  }

  /**
   * Verify a bearer token and project it to a {@link SessionUser}. Throws
   * {@link UnauthorizedError} (→ HTTP 401) when the token is missing required
   * claims, is expired, or fails signature verification.
   */
  async verify(token: string): Promise<SessionUser> {
    const key = await this.resolveSigningKey();
    let payload: jwt.JwtPayload;
    try {
      const decoded = jwt.verify(token, key, {
        algorithms: [this.config.algorithm ?? DEFAULT_ALGORITHM],
        ...(this.config.issuer === undefined ? {} : { issuer: this.config.issuer }),
        ...(this.config.audience === undefined ? {} : { audience: this.config.audience }),
      });
      if (typeof decoded === "string") {
        throw new UnauthorizedError("Malformed session token");
      }
      payload = decoded;
    } catch (cause) {
      if (cause instanceof UnauthorizedError) {
        throw cause;
      }
      throw new UnauthorizedError("Invalid or expired session token", { cause });
    }

    const sub = payload.sub;
    const role = (payload as Record<string, unknown>).role;
    if (typeof sub !== "string" || sub.length === 0 || !isRole(role)) {
      throw new UnauthorizedError("Session token is missing subject/role claims");
    }
    return { sub, role };
  }

  /** Resolve (and cache) the signing key from config or the SecretsProvider. */
  private async resolveSigningKey(): Promise<string> {
    if (this.config.signingKey !== undefined) {
      return this.config.signingKey;
    }
    if (this.cachedKey !== undefined) {
      return this.cachedKey;
    }
    if (this.secrets === undefined) {
      throw new UnauthorizedError(
        "JWT signing key unavailable: no static key and no SecretsProvider configured",
      );
    }
    const key = await this.secrets.getSecret(
      this.config.signingKeySecretName ?? DEFAULT_SIGNING_KEY_SECRET,
    );
    this.cachedKey = key;
    return key;
  }
}
