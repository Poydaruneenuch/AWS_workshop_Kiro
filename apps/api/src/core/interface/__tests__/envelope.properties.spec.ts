/**
 * Correctness property P2 — Response envelope round-trip (correctness.md).
 *
 * "data ใด ๆ ที่ผ่าน envelope แล้ว unwrap ต้องได้ค่าเดิม และ meta.requestId เป็น UUID เสมอ"
 *
 * Validates the foundation ResponseEnvelopeInterceptor's pure core
 * (wrapEnvelope / unwrapEnvelope) and the requestId UUID guarantee.
 *
 * Runs in the `pbt` Vitest project (include: ** /*.properties.spec.ts).
 */
import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  isUuid,
  unwrapEnvelope,
  wrapEnvelope,
} from "../http/response-envelope";

// correctness.md Test Configuration: 300 runs per property.
const NUM_RUNS = 300;

describe("P2: Response envelope round-trip", () => {
  it("unwrap(wrap(data)) deep-equals the original data", () => {
    fc.assert(
      fc.property(fc.jsonValue(), (data) => {
        const env = wrapEnvelope(data, {
          requestId: "55555555-5555-4555-8555-555555555555",
        });
        expect(unwrapEnvelope(env)).toEqual(data);
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("meta.requestId is always a UUID, regardless of the incoming candidate", () => {
    const requestIdCandidate = fc.oneof(
      fc.constant(undefined),
      fc.uuid(),
      fc.string(),
      fc.constant(""),
    );

    fc.assert(
      fc.property(fc.jsonValue(), requestIdCandidate, (data, candidate) => {
        const env = wrapEnvelope(data, { requestId: candidate });
        expect(isUuid(env.meta.requestId)).toBe(true);
        // A valid incoming UUID must be preserved (correlation propagation).
        if (typeof candidate === "string" && isUuid(candidate)) {
          expect(env.meta.requestId).toBe(candidate);
        }
      }),
      { numRuns: NUM_RUNS },
    );
  });

  it("handles edge cases: null, empty object/array, deeply nested", () => {
    const cases: unknown[] = [
      null,
      {},
      [],
      { a: { b: { c: [1, 2, { d: null }] } } },
    ];
    for (const data of cases) {
      const env = wrapEnvelope(data, { requestId: undefined });
      expect(unwrapEnvelope(env)).toEqual(data);
      expect(isUuid(env.meta.requestId)).toBe(true);
    }
  });
});
