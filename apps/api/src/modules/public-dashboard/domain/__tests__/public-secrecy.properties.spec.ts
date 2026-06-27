import { describe, it, expect } from "vitest";
import fc from "fast-check";

import {
  PublicResultsProjector,
  PUBLIC_WHITELIST,
  BANNED_FIELDS,
  type PublishedResultsSource,
} from "../index";

/**
 * P-PD2 — Public-payload secrecy (no PII / no ballot content / no identity)
 * (correctness.md, US-022 PDPA / ballot secrecy, D3-9).
 *
 * For any source — INCLUDING ones with injected identity / PII / ballot-content
 * fields (`voterId`, `nationalId`, `voteToken`, `trackingId`, `choices`,
 * `ciphertext`) at every nesting level — the projected view's JSON form:
 *   1. contains none of the banned field NAMES nor any injected secret VALUE;
 *   2. has every key drawn exclusively from {@link PUBLIC_WHITELIST}.
 *
 * Legitimate text fields are generated from a safe alphabet that can never
 * contain a banned token, so a positive `toContain` match can only come from a
 * genuine leak. Pure domain logic — no DB / network. 200 runs.
 */

const LAST_UPDATED = "2026-06-25T19:30:00.000Z";

/** A unique sentinel value tagging every injected secret, so leaks are detectable. */
const SECRET_SENTINEL = "__LEAKED_SECRET__";

/** Safe identifier: only `prefix-<digits>` — can never contain a banned token. */
const safeId = (prefix: string): fc.Arbitrary<string> =>
  fc.integer({ min: 0, max: 1_000_000 }).map((n) => `${prefix}-${n}`);

/** The bag of banned fields injected into every object (keys + sentinel values). */
function secretBag(tag: string): Record<string, unknown> {
  return {
    voterId: `${SECRET_SENTINEL}-voter-${tag}`,
    nationalId: `${SECRET_SENTINEL}-nid-${tag}`,
    voteToken: `${SECRET_SENTINEL}-tok-${tag}`,
    trackingId: `${SECRET_SENTINEL}-trk-${tag}`,
    choices: [`${SECRET_SENTINEL}-choice-${tag}`],
    ciphertext: `${SECRET_SENTINEL}-ct-${tag}`,
    // a nested object carrying secrets too (forward-compat / deep leak guard)
    pii: { fullName: `${SECRET_SENTINEL}-name-${tag}`, dob: `${SECRET_SENTINEL}-dob` },
  };
}

const candidateArb = fc
  .record({
    candidateId: safeId("cand"),
    number: fc.option(fc.integer({ min: 0, max: 999 }), { nil: undefined }),
    name: fc.option(safeId("name"), { nil: undefined }),
    count: fc.integer({ min: 0, max: 5_000_000 }),
  })
  .map((c) => ({ ...c, ...secretBag("cand") }));

const districtArb = fc
  .record({
    districtCode: safeId("BKK"),
    candidates: fc.array(candidateArb, { maxLength: 5 }),
    noVote: fc.integer({ min: 0, max: 1_000_000 }),
  })
  .map((d) => ({ ...d, ...secretBag("district") }));

const sourceArb: fc.Arbitrary<PublishedResultsSource> = fc
  .record({
    electionId: safeId("elec"),
    governor: fc
      .record({
        candidates: fc.array(candidateArb, { maxLength: 6 }),
        noVote: fc.integer({ min: 0, max: 1_000_000 }),
        turnout: fc.integer({ min: 0, max: 5_000_000 }),
      })
      .map((g) => ({ ...g, ...secretBag("gov") })),
    districts: fc.array(districtArb, { maxLength: 8 }),
    verification: fc
      .record({ merkleRoot: fc.hexaString({ minLength: 0, maxLength: 64 }) })
      .map((v) => ({ ...v, transcriptRef: `${SECRET_SENTINEL}-transcript`, ...secretBag("ver") })),
    publishedAt: fc.option(fc.date().map((d) => d.toISOString()), { nil: undefined }),
  })
  .map((s) => ({ ...s, ...secretBag("root") })) as unknown as fc.Arbitrary<PublishedResultsSource>;

/** Collects every property key appearing anywhere in a JSON value. */
function collectKeys(value: unknown, into: Set<string>): void {
  if (Array.isArray(value)) {
    value.forEach((v) => collectKeys(v, into));
  } else if (value !== null && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      into.add(k);
      collectKeys(v, into);
    }
  }
}

describe("P-PD2: Public-payload secrecy", () => {
  it("never leaks a banned field name or any injected secret value", () => {
    fc.assert(
      fc.property(sourceArb, (source) => {
        const json = JSON.stringify(
          PublicResultsProjector.project(source, { lastUpdatedAt: LAST_UPDATED }),
        );
        for (const banned of BANNED_FIELDS) {
          expect(json).not.toContain(banned);
        }
        // transcriptRef is NOT public either (only merkleRoot is).
        expect(json).not.toContain("transcriptRef");
        // No injected secret value (under any unknown key) survives.
        expect(json).not.toContain(SECRET_SENTINEL);
      }),
      { numRuns: 200 },
    );
  });

  it("emits only keys that are members of PUBLIC_WHITELIST", () => {
    fc.assert(
      fc.property(sourceArb, (source) => {
        const view = PublicResultsProjector.project(source, { lastUpdatedAt: LAST_UPDATED });
        const keys = new Set<string>();
        collectKeys(JSON.parse(JSON.stringify(view)), keys);
        for (const key of keys) {
          expect(PUBLIC_WHITELIST).toContain(key);
        }
      }),
      { numRuns: 200 },
    );
  });
});
