import { ForbiddenException, type ArgumentsHost } from "@nestjs/common";
import { describe, expect, it } from "vitest";

import {
  ConflictError,
  DependencyUnavailableError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
} from "../../domain/app-error";
import { GlobalExceptionFilter } from "../http/global-exception.filter";
import { REQUEST_ID_PROPERTY } from "../http/correlation-id";

const REQUEST_ID = "22222222-2222-4222-8222-222222222222";

interface Captured {
  status: number;
  body: { error: { code: string; message: string; requestId: string; details?: unknown } };
}

function runFilter(exception: unknown, withRequestId = true): Captured {
  const captured = {} as Captured;
  const response = {
    status(code: number) {
      captured.status = code;
      return this;
    },
    json(body: unknown) {
      captured.body = body as Captured["body"];
      return this;
    },
  };
  const request = withRequestId ? { [REQUEST_ID_PROPERTY]: REQUEST_ID, headers: {} } : { headers: {} };
  const host = {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
  } as unknown as ArgumentsHost;

  new GlobalExceptionFilter().catch(exception, host);
  return captured;
}

describe("GlobalExceptionFilter", () => {
  it.each([
    [new ValidationError("bad"), 400, "VALIDATION_ERROR"],
    [new UnauthorizedError(), 401, "UNAUTHORIZED"],
    [new ForbiddenError(), 403, "FORBIDDEN"],
    [new NotFoundError(), 404, "NOT_FOUND"],
    [new ConflictError(), 409, "CONFLICT"],
    [new DependencyUnavailableError(), 503, "DEPENDENCY_UNAVAILABLE"],
  ])("maps %s to status %i / code %s", (error, status, code) => {
    const result = runFilter(error);
    expect(result.status).toBe(status);
    expect(result.body.error.code).toBe(code);
    expect(result.body.error.requestId).toBe(REQUEST_ID);
  });

  it("includes structured details from the AppError", () => {
    const details = [{ field: "districtCode", issue: "required" }];
    const result = runFilter(new ValidationError("bad", { details: details as never }));
    expect(result.body.error.details).toEqual(details);
  });

  it("maps an unknown error to 500 INTERNAL_ERROR without leaking the message", () => {
    const result = runFilter(new Error("secret stack detail"));
    expect(result.status).toBe(500);
    expect(result.body.error.code).toBe("INTERNAL_ERROR");
    expect(result.body.error.message).toBe("Internal server error");
    expect(result.body.error.message).not.toContain("secret");
  });

  it("maps a NestJS HttpException using its own status", () => {
    const result = runFilter(new ForbiddenException("nope"));
    expect(result.status).toBe(403);
    expect(result.body.error.code).toBe("FORBIDDEN");
  });

  it("mints a requestId when the request has none", () => {
    const result = runFilter(new NotFoundError(), false);
    expect(result.body.error.requestId).toMatch(/^[0-9a-f-]{36}$/i);
  });
});
