/**
 * Correctness property P3 — RBAC decision monotonicity (correctness.md).
 *
 * Property: a user without a required role is always denied, and a user whose
 * role is in the required set is always allowed — the decision depends only on
 * its inputs (no external/guard-local state). Formally, for any `userRole` and
 * any `required`:
 *
 *     canAccess(userRole, required) === required.includes(userRole)
 *
 * fast-check (run under the Vitest `pbt` project). 300 runs per property.
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";

import { ALL_ROLES, Role } from "../../domain";
import { canAccess } from "./rbac";

const NUM_RUNS = 300;

/** Generator: any known role. */
const roleArb: fc.Arbitrary<Role> = fc.constantFrom(...ALL_ROLES);

/** Generator: any (possibly empty, deduplicated) subset of roles. */
const requiredRolesArb: fc.Arbitrary<Role[]> = fc.uniqueArray(
  fc.constantFrom(...ALL_ROLES),
  { maxLength: ALL_ROLES.length },
);

describe("P3: RBAC decision monotonicity (canAccess)", () => {
  it("allows iff the user role is in the required set", () => {
    fc.assert(
      fc.property(roleArb, requiredRolesArb, (userRole, required) => {
        const allowed = canAccess(userRole, required);
        expect(allowed).toBe(required.includes(userRole));
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("denies everyone when the required set is empty (no role grants access)", () => {
    fc.assert(
      fc.property(roleArb, (userRole) => {
        expect(canAccess(userRole, [])).toBe(false);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("is deterministic — repeated calls yield the same decision", () => {
    fc.assert(
      fc.property(roleArb, requiredRolesArb, (userRole, required) => {
        const first = canAccess(userRole, required);
        const second = canAccess(userRole, required);
        expect(second).toBe(first);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("a user holding a required role is never denied (monotonic grant)", () => {
    fc.assert(
      fc.property(
        roleArb,
        requiredRolesArb,
        (userRole, required) => {
          // Ensure the user's role is part of the required set.
          const withUser = required.includes(userRole)
            ? required
            : [...required, userRole];
          expect(canAccess(userRole, withUser)).toBe(true);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
