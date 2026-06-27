/**
 * RBAC unit tests (TDD, task 6.4) — `canAccess`, RolesGuard, and AuthGuard.
 *
 * Example-based coverage complementing the P3 property suite
 * (`rbac.properties.spec.ts`). Runs under the Vitest `unit` project.
 */
import "reflect-metadata";
import { describe, expect, it, vi } from "vitest";
import type { ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";

import { ForbiddenError, Role, UnauthorizedError } from "../../domain";
import { canAccess } from "./rbac";
import { RolesGuard } from "./roles.guard";
import { AuthGuard } from "./auth.guard";
import { ROLES_METADATA_KEY } from "./roles.decorator";
import { REQUEST_USER_PROPERTY, type SessionUser } from "./session-user";
import type { JwtService } from "./jwt.service";

/** Build a minimal ExecutionContext over a request object + handler metadata. */
function makeContext(
  request: Record<string, unknown>,
  requiredRoles?: Role[],
): ExecutionContext {
  const handler = (): void => undefined;
  if (requiredRoles !== undefined) {
    Reflect.defineMetadata(ROLES_METADATA_KEY, requiredRoles, handler);
  }
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => handler,
    getClass: () => class {},
  } as unknown as ExecutionContext;
}

describe("canAccess", () => {
  it("allows when the role is in the required set", () => {
    expect(canAccess(Role.EC_ADMIN, [Role.EC_ADMIN, Role.OBSERVER])).toBe(true);
  });

  it("denies when the role is not in the required set", () => {
    expect(canAccess(Role.VOTER, [Role.EC_ADMIN])).toBe(false);
  });

  it("denies when no roles are required (empty set)", () => {
    expect(canAccess(Role.EC_ADMIN, [])).toBe(false);
  });
});

describe("RolesGuard", () => {
  const guard = new RolesGuard(new Reflector());

  it("allows when no @Roles metadata is present (public route)", () => {
    const ctx = makeContext({ [REQUEST_USER_PROPERTY]: { sub: "s", role: Role.VOTER } });
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it("allows when the user holds a required role", () => {
    const user: SessionUser = { sub: "admin-1", role: Role.EC_ADMIN };
    const ctx = makeContext({ [REQUEST_USER_PROPERTY]: user }, [Role.EC_ADMIN]);
    expect(guard.canActivate(ctx)).toBe(true);
  });

  it("throws ForbiddenError when the user lacks the required role", () => {
    const user: SessionUser = { sub: "voter-1", role: Role.VOTER };
    const ctx = makeContext({ [REQUEST_USER_PROPERTY]: user }, [Role.EC_ADMIN]);
    expect(() => guard.canActivate(ctx)).toThrow(ForbiddenError);
  });

  it("throws UnauthorizedError when a role is required but no user is present", () => {
    const ctx = makeContext({}, [Role.OBSERVER]);
    expect(() => guard.canActivate(ctx)).toThrow(UnauthorizedError);
  });
});

describe("AuthGuard", () => {
  it("attaches the verified user to the request and allows", async () => {
    const user: SessionUser = { sub: "oidc-sub", role: Role.OBSERVER };
    const jwtService = { verify: vi.fn().mockResolvedValue(user) } as unknown as JwtService;
    const guard = new AuthGuard(jwtService);
    const request: Record<string, unknown> = {
      headers: { authorization: "Bearer good.token.here" },
    };
    const ctx = makeContext(request);

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(request[REQUEST_USER_PROPERTY]).toEqual(user);
    expect(jwtService.verify).toHaveBeenCalledWith("good.token.here");
  });

  it("throws UnauthorizedError when the bearer token is missing", async () => {
    const jwtService = { verify: vi.fn() } as unknown as JwtService;
    const guard = new AuthGuard(jwtService);
    const ctx = makeContext({ headers: {} });

    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(UnauthorizedError);
    expect(jwtService.verify).not.toHaveBeenCalled();
  });

  it("propagates UnauthorizedError when verification fails", async () => {
    const jwtService = {
      verify: vi.fn().mockRejectedValue(new UnauthorizedError("bad token")),
    } as unknown as JwtService;
    const guard = new AuthGuard(jwtService);
    const ctx = makeContext({ headers: { authorization: "Bearer bad" } });

    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(UnauthorizedError);
  });
});
