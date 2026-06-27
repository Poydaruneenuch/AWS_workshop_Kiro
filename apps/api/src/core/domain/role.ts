/**
 * Role — RBAC roles for the online-election-system (D3-8: RBAC).
 *
 * Mirrors data-model.md (Role enum) and tech.md authorization model.
 * Pure TypeScript — no framework / IO imports.
 */

/** Access-control roles. */
export enum Role {
  /** Eligible citizen casting a ballot (authenticated via Digital ID session). */
  VOTER = "VOTER",
  /** Election Commission administrator. */
  EC_ADMIN = "EC_ADMIN",
  /** Election observer (read-only transparency access). */
  OBSERVER = "OBSERVER",
  /** Unauthenticated / public access. */
  PUBLIC = "PUBLIC",
}

/** All roles as a readonly tuple (stable iteration order). */
export const ALL_ROLES: readonly Role[] = [Role.VOTER, Role.EC_ADMIN, Role.OBSERVER, Role.PUBLIC] as const;

/** Type guard: is the value a known {@link Role}? */
export function isRole(value: unknown): value is Role {
  return typeof value === "string" && (ALL_ROLES as readonly string[]).includes(value);
}
