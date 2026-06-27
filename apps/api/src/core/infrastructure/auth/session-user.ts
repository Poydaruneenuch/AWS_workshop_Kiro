/**
 * Session user shape attached to the request by {@link AuthGuard} after a valid
 * internal session JWT is verified (core/infrastructure/auth).
 *
 * Pure types + helpers (no framework import). Request is typed structurally so
 * the guards/decorators stay decoupled from a specific HTTP engine.
 */
import type { Role } from "../../domain";

/** The authenticated principal derived from the internal session JWT. */
export interface SessionUser {
  /** OIDC subject identifier (`sub` claim). */
  readonly sub: string;
  /** RBAC role carried in the token (`role` claim). */
  readonly role: Role;
}

/** Property under which {@link AuthGuard} stashes the {@link SessionUser}. */
export const REQUEST_USER_PROPERTY = "user";

/** Minimal structural view of an authenticated HTTP request. */
export interface AuthenticatedRequest {
  headers: Record<string, string | string[] | undefined>;
  [REQUEST_USER_PROPERTY]?: SessionUser;
}

/**
 * Extract a bearer token from an `Authorization: Bearer <token>` header.
 * Returns `undefined` when the header is missing or malformed.
 */
export function extractBearerToken(request: AuthenticatedRequest): string | undefined {
  const raw = request.headers["authorization"] ?? request.headers["Authorization"];
  const header = Array.isArray(raw) ? raw[0] : raw;
  if (typeof header !== "string") {
    return undefined;
  }
  const match = /^Bearer[ ]+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : undefined;
}
