import { describe, it, expect } from "vitest";
import fc from "fast-check";

import {
  PublicResultsProjector,
  type PublicCandidateView,
  type PublishedResultsSource,
  type SourceCandidateResult,
} from "../index";

/**
 * P-PD1 — Projection fidelity (source ↔ public view) (correctness.md,
 * US-022.1 / US-022.2).
 *
 * For any {@link PublishedResultsSource}, `PublicResultsProjector.project`
 * preserves EXACTLY: every per-candidate total (governor + each district, in
 * order), turnout, governor no-vote, every district (code + council totals +
 * no-vote, no reordering / dropping), and the verification Merkle root.
 *
 * Pure domain logic — no DB / network. 200 runs.
 */

const LAST_UPDATED = "2026-06-25T19:30:00.000Z";

const candidateArb: fc.Arbitrary<SourceCandidateResult> = fc.record(
  {
    candidateId: fc.string({ minLength: 1, maxLength: 16 }),
    number: fc.option(fc.integer({ min: 0, max: 999 }), { nil: undefined }),
    name: fc.option(fc.string({ maxLength: 24 }), { nil: undefined }),
    count: fc.integer({ min: 0, max: 5_000_000 }),
  },
  { requiredKeys: ["candidateId", "count"] },
);

const districtArb = fc.record({
  districtCode: fc.string({ minLength: 1, maxLength: 12 }),
  candidates: fc.array(candidateArb, { maxLength: 6 }),
  noVote: fc.integer({ min: 0, max: 1_000_000 }),
});

const sourceArb: fc.Arbitrary<PublishedResultsSource> = fc.record(
  {
    electionId: fc.string({ minLength: 1, maxLength: 16 }),
    governor: fc.record({
      candidates: fc.array(candidateArb, { maxLength: 8 }),
      noVote: fc.integer({ min: 0, max: 1_000_000 }),
      turnout: fc.integer({ min: 0, max: 5_000_000 }),
    }),
    // 0..50 districts, mirroring Bangkok's 50 districts (incl. the 0-district edge).
    districts: fc.array(districtArb, { maxLength: 50 }),
    verification: fc.record({ merkleRoot: fc.hexaString({ minLength: 0, maxLength: 64 }) }),
    publishedAt: fc.option(fc.date().map((d) => d.toISOString()), { nil: undefined }),
  },
  { requiredKeys: ["electionId", "governor", "districts", "verification"] },
);

/** The public-whitelist projection of a single source candidate (mirrors projector). */
function pickPublic(c: SourceCandidateResult): PublicCandidateView {
  const out: { -readonly [K in keyof PublicCandidateView]: PublicCandidateView[K] } = {
    candidateId: c.candidateId,
    count: c.count,
  };
  if (c.number !== undefined) {
    out.number = c.number;
  }
  if (c.name !== undefined) {
    out.name = c.name;
  }
  return out;
}

const sum = (cs: readonly { count: number }[]): number => cs.reduce((a, c) => a + c.count, 0);

describe("P-PD1: Projection fidelity", () => {
  it("preserves every per-candidate total, district, turnout, noVote, and merkleRoot", () => {
    fc.assert(
      fc.property(sourceArb, (source) => {
        const view = PublicResultsProjector.project(source, { lastUpdatedAt: LAST_UPDATED });

        // Governor: per-candidate totals (order-preserving), turnout, no-vote.
        expect(view.governor.candidates).toEqual(source.governor.candidates.map(pickPublic));
        expect(view.governor.turnout).toBe(source.governor.turnout);
        expect(view.governor.noVote).toBe(source.governor.noVote);

        // Districts: code + council total + no-vote, no reordering / dropping.
        expect(view.districts.map((d) => [d.districtCode, sum(d.candidates), d.noVote])).toEqual(
          source.districts.map((d) => [d.districtCode, sum(d.candidates), d.noVote]),
        );
        // And each district's per-candidate totals exactly.
        expect(view.districts.map((d) => d.candidates)).toEqual(
          source.districts.map((d) => d.candidates.map(pickPublic)),
        );

        // Verification Merkle root exactly.
        expect(view.verification.merkleRoot).toBe(source.verification.merkleRoot);

        // Timestamps: publishedAt from source, lastUpdatedAt from caller.
        expect(view.publishedAt).toBe(source.publishedAt);
        expect(view.lastUpdatedAt).toBe(LAST_UPDATED);
      }),
      { numRuns: 200 },
    );
  });
});
