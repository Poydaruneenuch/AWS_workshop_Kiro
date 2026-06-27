import { describe, it, expect } from "vitest";

import { Role, ALL_ROLES, isRole } from "../role";

describe("Role", () => {
  it("defines the four RBAC roles with stable string values", () => {
    expect(Role.VOTER).toBe("VOTER");
    expect(Role.EC_ADMIN).toBe("EC_ADMIN");
    expect(Role.OBSERVER).toBe("OBSERVER");
    expect(Role.PUBLIC).toBe("PUBLIC");
  });

  it("ALL_ROLES contains every role exactly once", () => {
    expect(ALL_ROLES).toEqual([Role.VOTER, Role.EC_ADMIN, Role.OBSERVER, Role.PUBLIC]);
    expect(new Set(ALL_ROLES).size).toBe(ALL_ROLES.length);
  });

  describe("isRole", () => {
    it("accepts every known role value", () => {
      for (const role of ALL_ROLES) {
        expect(isRole(role)).toBe(true);
      }
    });

    it("rejects unknown or non-string values", () => {
      expect(isRole("ADMIN")).toBe(false);
      expect(isRole("")).toBe(false);
      expect(isRole(undefined)).toBe(false);
      expect(isRole(123)).toBe(false);
      expect(isRole(null)).toBe(false);
    });
  });
});
