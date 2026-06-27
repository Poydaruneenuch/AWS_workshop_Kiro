/**
 * RolesGuard (core/infrastructure/auth).
 *
 * Reads the roles required by a handler/controller from the `@Roles()` metadata
 * and enforces RBAC using the pure {@link canAccess} predicate. Must run after
 * {@link AuthGuard} so the {@link SessionUser} is present on the request.
 *
 * Behaviour:
 *  - No `@Roles()` (or an empty list) ⇒ not role-restricted ⇒ allow.
 *  - `@Roles(...)` present but no authenticated user ⇒ 401 UnauthorizedError.
 *  - `@Roles(...)` present and `canAccess` is false ⇒ 403 ForbiddenError.
 *
 * The decision itself is delegated to {@link canAccess} (correctness.md — P3:
 * RBAC decision monotonicity) so it carries no guard-local state.
 */
import {
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";

import { ForbiddenError, UnauthorizedError, type Role } from "../../domain";
import { canAccess } from "./rbac";
import { ROLES_METADATA_KEY } from "./roles.decorator";
import {
  REQUEST_USER_PROPERTY,
  type AuthenticatedRequest,
} from "./session-user";

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<Role[] | undefined>(
      ROLES_METADATA_KEY,
      [context.getHandler(), context.getClass()],
    );

    // No restriction declared ⇒ route is not role-gated.
    if (requiredRoles === undefined || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request[REQUEST_USER_PROPERTY];
    if (user === undefined) {
      throw new UnauthorizedError("Authentication required");
    }

    if (!canAccess(user.role, requiredRoles)) {
      throw new ForbiddenError("Insufficient role for this resource", {
        details: { requiredRoles, role: user.role },
      });
    }
    return true;
  }
}
