import { describe, expect, it } from "vitest";

import {
  buildMeta,
  isEnvelope,
  isPaginated,
  paginated,
  unwrapEnvelope,
  wrapEnvelope,
} from "../http/response-envelope";

const UUID = "11111111-1111-4111-8111-111111111111";

describe("response-envelope helpers", () => {
  it("wrap then unwrap returns the original data", () => {
    const data = { name: "ผู้ว่าฯ", choices: [1, 2, 3] };
    const env = wrapEnvelope(data, { requestId: UUID });

    expect(unwrapEnvelope(env)).toEqual(data);
    expect(env.meta.requestId).toBe(UUID);
    expect(typeof env.meta.timestamp).toBe("string");
  });

  it("mints a UUID requestId when the context lacks a valid one", () => {
    const meta = buildMeta({ requestId: "not-a-uuid" });
    expect(meta.requestId).not.toBe("not-a-uuid");
    expect(meta.requestId).toMatch(/^[0-9a-f-]{36}$/i);
  });

  it("honours an injected timestamp for determinism", () => {
    const ts = "2026-01-01T00:00:00.000Z";
    expect(buildMeta({ requestId: UUID, timestamp: ts }).timestamp).toBe(ts);
  });

  it("attaches pagination meta when provided", () => {
    const meta = buildMeta({
      requestId: UUID,
      pagination: { page: 2, pageSize: 20, total: 134 },
    });
    expect(meta).toMatchObject({ page: 2, pageSize: 20, total: 134 });
  });

  it("paginated() round-trips through isPaginated", () => {
    const payload = paginated([1, 2], { page: 1, pageSize: 20, total: 2 });
    expect(isPaginated(payload)).toBe(true);
    expect(isPaginated({ items: [] })).toBe(false);
  });

  it("isEnvelope detects a fully-formed envelope", () => {
    expect(isEnvelope(wrapEnvelope({ a: 1 }, { requestId: UUID }))).toBe(true);
    expect(isEnvelope({ data: 1, meta: { requestId: "nope" } })).toBe(false);
    expect(isEnvelope({ data: 1 })).toBe(false);
    expect(isEnvelope(null)).toBe(false);
  });
});
