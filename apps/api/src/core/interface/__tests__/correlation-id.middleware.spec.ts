import { describe, expect, it } from "vitest";

import {
  CORRELATION_ID_HEADER,
  getRequestId,
  isUuid,
} from "../http/correlation-id";
import { CorrelationIdMiddleware } from "../http/correlation-id.middleware";

function run(headers: Record<string, string | string[] | undefined>) {
  const req = { headers } as { headers: typeof headers; correlationId?: string };
  const setHeaders: Record<string, string> = {};
  const res = {
    setHeader(name: string, value: string) {
      setHeaders[name] = value;
    },
  };
  let nextCalled = false;
  new CorrelationIdMiddleware().use(req, res, () => {
    nextCalled = true;
  });
  return { req, setHeaders, nextCalled };
}

describe("CorrelationIdMiddleware", () => {
  it("generates a UUID when no correlation header is present", () => {
    const { req, setHeaders, nextCalled } = run({});
    const id = getRequestId(req);
    expect(isUuid(id)).toBe(true);
    expect(setHeaders[CORRELATION_ID_HEADER]).toBe(id);
    expect(nextCalled).toBe(true);
  });

  it("reuses an incoming valid UUID correlation id", () => {
    const incoming = "33333333-3333-4333-8333-333333333333";
    const { req, setHeaders } = run({ [CORRELATION_ID_HEADER]: incoming });
    expect(getRequestId(req)).toBe(incoming);
    expect(setHeaders[CORRELATION_ID_HEADER]).toBe(incoming);
  });

  it("replaces a non-UUID incoming correlation id with a generated UUID", () => {
    const { req } = run({ [CORRELATION_ID_HEADER]: "not-a-uuid" });
    const id = getRequestId(req);
    expect(id).not.toBe("not-a-uuid");
    expect(isUuid(id)).toBe(true);
  });
});
