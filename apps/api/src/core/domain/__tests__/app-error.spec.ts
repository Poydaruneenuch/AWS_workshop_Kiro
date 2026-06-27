import { describe, it, expect } from "vitest";

import {
  AppError,
  ValidationError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ConflictError,
  DependencyUnavailableError,
  ErrorCode,
} from "../app-error";

describe("AppError hierarchy", () => {
  it("base AppError carries the supplied semantic code and message", () => {
    const e = new AppError(ErrorCode.INTERNAL, "kaboom");
    expect(e).toBeInstanceOf(Error);
    expect(e).toBeInstanceOf(AppError);
    expect(e.code).toBe("INTERNAL_ERROR");
    expect(e.message).toBe("kaboom");
    expect(e.name).toBe("AppError");
  });

  const cases: ReadonlyArray<{
    name: string;
    make: () => AppError;
    code: ErrorCode;
  }> = [
    { name: "ValidationError", make: () => new ValidationError(), code: ErrorCode.VALIDATION },
    { name: "UnauthorizedError", make: () => new UnauthorizedError(), code: ErrorCode.UNAUTHORIZED },
    { name: "ForbiddenError", make: () => new ForbiddenError(), code: ErrorCode.FORBIDDEN },
    { name: "NotFoundError", make: () => new NotFoundError(), code: ErrorCode.NOT_FOUND },
    { name: "ConflictError", make: () => new ConflictError(), code: ErrorCode.CONFLICT },
    {
      name: "DependencyUnavailableError",
      make: () => new DependencyUnavailableError(),
      code: ErrorCode.DEPENDENCY_UNAVAILABLE,
    },
  ];

  for (const { name, make, code } of cases) {
    describe(name, () => {
      it(`has the ${code} code`, () => {
        expect(make().code).toBe(code);
      });

      it("is an instance of AppError and Error", () => {
        const e = make();
        expect(e).toBeInstanceOf(AppError);
        expect(e).toBeInstanceOf(Error);
      });

      it("sets name to the subclass name", () => {
        expect(make().name).toBe(name);
      });

      it("is detected by AppError.isAppError", () => {
        expect(AppError.isAppError(make())).toBe(true);
      });
    });
  }

  it("carries structured details", () => {
    const e = new ValidationError("bad", { details: { field: "districtCode" } });
    expect(e.details).toEqual({ field: "districtCode" });
  });

  it("preserves the underlying cause", () => {
    const cause = new Error("root");
    const e = new DependencyUnavailableError("kms down", { cause });
    expect(e.cause).toBe(cause);
  });

  it("toJSON omits the cause and includes code/message/details", () => {
    const e = new ConflictError("dup", { details: { id: 1 }, cause: new Error("x") });
    expect(e.toJSON()).toEqual({
      name: "ConflictError",
      code: "CONFLICT",
      message: "dup",
      details: { id: 1 },
    });
  });

  it("isAppError returns false for non-AppError values", () => {
    expect(AppError.isAppError(new Error("plain"))).toBe(false);
    expect(AppError.isAppError("nope")).toBe(false);
    expect(AppError.isAppError(null)).toBe(false);
  });
});
