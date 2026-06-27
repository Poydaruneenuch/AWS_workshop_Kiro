/**
 * `@CurrentUser()` param decorator (core/infrastructure/auth).
 *
 * Extracts the {@link SessionUser} that {@link AuthGuard} attached to the
 * request. Use only on routes protected by {@link AuthGuard}; otherwise the
 * value is `undefined`.
 */
import { createParamDecorator, type ExecutionContext } from "@nestjs/common";

import {
  REQUEST_USER_PROPERTY,
  type AuthenticatedRequest,
  type SessionUser,
} from "./session-user";

/** Resolves to the authenticated {@link SessionUser} (or `undefined`). */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): SessionUser | undefined => {
    const request = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    return request[REQUEST_USER_PROPERTY];
  },
);
