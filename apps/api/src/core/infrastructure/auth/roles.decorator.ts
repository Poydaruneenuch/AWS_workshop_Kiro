/**
 * `@Roles()` decorator (core/infrastructure/auth).
 *
 * Annotates a controller class or handler with the RBAC roles allowed to reach
 * it. {@link RolesGuard} reads this metadata and enforces it via the pure
 * {@link canAccess} predicate. A route with no `@Roles()` is not role-restricted.
 */
import { SetMetadata, type CustomDecorator } from "@nestjs/common";

import type { Role } from "../../domain";

/** Reflector metadata key under which required roles are stored. */
export const ROLES_METADATA_KEY = "election:required-roles";

/**
 * Restrict a route/controller to the given roles.
 *
 * @example
 * ```ts
 * @Roles(Role.EC_ADMIN)
 * @Get("elections")
 * list() { ... }
 * ```
 */
export const Roles = (...roles: Role[]): CustomDecorator =>
  SetMetadata(ROLES_METADATA_KEY, roles);
