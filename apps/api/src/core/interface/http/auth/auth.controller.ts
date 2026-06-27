/**
 * AuthController (core/interface/http/auth).
 *
 * GET /auth/me — returns the current session/role derived from the internal
 * session JWT (api-spec.md — Foundation Endpoints). Protected by
 * {@link AuthGuard}; the {@link ResponseEnvelopeInterceptor} wraps the body as
 * `{ data, meta }`. Returns 401 UNAUTHENTICATED when the token is missing or
 * invalid (raised by the guard).
 */
import { Controller, Get, UseGuards } from "@nestjs/common";

import type { Role } from "../../../domain";
import {
  AuthGuard,
  CurrentUser,
  type SessionUser,
} from "../../../infrastructure/auth";

/** Response shape for GET /auth/me. */
export interface AuthMeResponse {
  /** OIDC subject identifier. */
  readonly subject: string;
  /** RBAC role of the current session. */
  readonly role: Role;
}

@Controller("auth")
@UseGuards(AuthGuard)
export class AuthController {
  /** Returns `{ subject, role }` for the authenticated session. */
  @Get("me")
  me(@CurrentUser() user: SessionUser): AuthMeResponse {
    return { subject: user.sub, role: user.role };
  }
}
