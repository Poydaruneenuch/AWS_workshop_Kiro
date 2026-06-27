/**
 * SessionIssuerPort — unit-local application port that mints the internal
 * session credential once authentication completes.
 *
 * Backed in production by `SessionJwtIssuer`, which wraps the foundation
 * JwtService to issue a short-lived (~15 min, no-refresh) Bearer token
 * (components.md). The application layer depends only on this interface.
 *
 * Pure TypeScript — no framework / IO imports.
 */

import { Role } from "../../../../core/domain";

/** Request to issue a session credential for an authenticated subject. */
export interface IssueSessionRequest {
  /** The authenticated OIDC subject (`sub`). */
  readonly sub: string;
  /** The role granted to the session (voters authenticate via this flow). */
  readonly role: Role;
}

/** A freshly issued session credential. */
export interface IssuedSession {
  /** The signed internal session token (Bearer). */
  readonly accessToken: string;
  /** Token lifetime in seconds. */
  readonly expiresIn: number;
}

/** Mints internal session credentials after successful authentication. */
export interface SessionIssuerPort {
  /** Issues a session credential for `{ sub, role }`. */
  issueSession(request: IssueSessionRequest): Promise<IssuedSession>;
}
