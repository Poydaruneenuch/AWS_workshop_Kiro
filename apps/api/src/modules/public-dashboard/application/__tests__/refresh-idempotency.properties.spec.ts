import { describe, it, expect } from "vitest";
import fc from "fast-check";

import { PublicResultsProjector, type PublishedResultsSource } from "../../domain";
import { RefreshResultsProjection } from "../use-cases/refresh-results-projection";
import {
  InMemoryProjectionCache,
  InMemoryProjectionRepository,
  InMemoryResultsQuerySource,
  InMemoryStreamPublisher,
} from "./fakes";

/**
 * P-PD3 — Refresh / consumer idempotency (correctness.md, US-022.3).
 *
 * For any {@link PublishedResultsSource}, applying `RefreshResultsProjection`
 * (project + upsert + cache + publish) N times with the same source and refresh
 * time yields the SAME stored projection as applying it once — the consumer is
 * safe under at-least-once delivery. Additionally, a later refresh carrying an
 * EQUAL `publishedAt` never regresses the stored snapshot.
 *
 * Pure orchestration over in-memory fakes — no DB / network. 200 runs.
 */

const NOW = new Date("2026-06-25T19:30:00.000Z");

const candidateArb = fc.record(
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
    districts: fc.array(districtArb, { maxLength: 50 }),
    verification: fc.record({ merkleRoot: fc.hexaString({ minLength: 0, maxLength: 64 }) }),
    publishedAt: fc.option(fc.date().map((d) => d.toISOString()), { nil: undefined }),
  },
  { requiredKeys: ["electionId", "governor", "districts", "verification"] },
) as fc.Arbitrary<PublishedResultsSource>;

/** Builds a fresh use case + its in-memory deps over one shared source. */
function harness(source: PublishedResultsSource) {
  const deps = {
    source: new InMemoryResultsQuerySource(source),
    repository: new InMemoryProjectionRepository(),
    cache: new InMemoryProjectionCache(),
    publisher: new InMemoryStreamPublisher(),
  };
  return { uc: new RefreshResultsProjection(deps), deps };
}

describe("P-PD3: Refresh / consumer idempotency", () => {
  it("applying the same source N times equals applying it once", async () => {
    await fc.assert(
      fc.asyncProperty(sourceArb, fc.integer({ min: 1, max: 5 }), async (source, n) => {
        const { uc, deps } = harness(source);

        for (let i = 0; i < n; i += 1) {
          await uc.execute({ electionId: source.electionId, now: NOW });
        }

        const expected = PublicResultsProjector.project(source, {
          lastUpdatedAt: NOW.toISOString(),
        });
        expect(await deps.repository.findByElection(source.electionId)).toEqual(expected);
        expect(deps.cache.peek(source.electionId)).toEqual(expected);
      }),
      { numRuns: 200 },
    );
  });

  it("a re-apply with an equal publishedAt does not regress the snapshot", async () => {
    await fc.assert(
      fc.asyncProperty(sourceArb, async (source) => {
        const { uc, deps } = harness(source);

        await uc.execute({ electionId: source.electionId, now: NOW });
        const afterFirst = await deps.repository.findByElection(source.electionId);

        // Re-apply with the SAME source (equal publishedAt) at a later wall time.
        const later = new Date(NOW.getTime() + 60_000);
        await uc.execute({ electionId: source.electionId, now: later });
        const afterSecond = await deps.repository.findByElection(source.electionId);

        // publishedAt (from source) is unchanged — no regression.
        expect(afterSecond?.publishedAt).toBe(afterFirst?.publishedAt);
      }),
      { numRuns: 200 },
    );
  });
});
