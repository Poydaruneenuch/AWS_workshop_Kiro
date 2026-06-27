/**
 * RBAC decision core (core/infrastructure/auth).
 *
 * `canAccess` is the single, **pure** authorization predicate enforced by
 * {@link RolesGuard}. It is intentionally free of any framework / IO / external
 * state so it is deterministic and property-testable (correctness.md — P3:
 * RBAC decision monotonicity).
 *
 * Decision rule: a user may access a resource iff the user's role appears in
 * the explicit set of required roles. An empty required set therefore denies
 * everyone — the "no restriction / public" case is handled one level up by the
 * guard (a route without a `@Roles()` decorator is not role-restricted at all),
 * never by widening this predicate.
 */
import { Role } from "../../domain";

/**
 * Pure RBAC decision: is `userRole` permitted given `requiredRoles`?
 *
 * Deterministic — depends only on its arguments. For any `userRole` and any
 * `requiredRoles`, the result equals `requiredRoles.includes(userRole)`.
 *
 * @param userRole - the authenticated principal's role.
 * @param requiredRoles - the roles explicitly allowed for the resource.
 * @returns `true` iff `userRole` is one of `requiredRoles`.
 */
export function canAccess(userRole: Role, requiredRoles: readonly Role[]): boolean {
  return requiredRoles.includes(userRole);
}
