/**
 * Unit tests — RefreshResultsProjection use case (US-022.3).
 *
 * Covers: refresh persists + caches + publishes (and projects identity-free),
 * the not-yet-published no-op (source `null`, nothing fabricated), idempotent
 * re-apply (same source → identical stored projection), and the monotonicity
 * guard (an older publishedAt never regresses the stored snapshot). Runs in the
 * `unit` Vitest project.
 */
import { describe, expect, it } from "vitest";

import { PublicResultsProjector } from "../../domain";
import { RefreshResultsProjection } from "../use-cases/refresh-results-projection";
import {
  buildSource,
  ELECTION,
  InMemoryProjectionCache,
  InMemoryProjectionRepository,
  InMemoryResultsQuerySource,
  InMemoryStreamPublisher,
} from "./fakes";

const NOW = new Date("2026-06-25T19:30:00.000Z");

function deps() {
  return {
    source: new InMemoryResultsQuerySource(),
    repository: new InMemoryProjectionRepository(),
    cache: new InMemoryProjectionCache(),
    publisher: new InMemoryStreamPublisher(),
  };
}

describe("RefreshResultsProjection", () => {
  it("projects, persists, caches, and broadcasts when the source is published", async () => {
    const d = deps();
    d.source.setSource(buildSource());

    const result = await new RefreshResultsProjection(d).execute({ electionId: ELECTION, now: NOW });

    expect(result.isOk()).toBe(true);
    const out = result.unwrap();
    expect(out.outcome).toBe("refreshed");

    const expected = PublicResultsProjector.project(buildSource(), {
      lastUpdatedAt: NOW.toISOString(),
    });
    expect(out.view).toEqual(expected);
    // Persisted (durable) + warmed (cache) + broadcast (SSE).
    expect(await d.repository.findByElection(ELECTION)).toEqual(expected);
    expect(d.cache.peek(ELECTION)).toEqual(expected);
    expect(d.publisher.published).toEqual([{ electionId: ELECTION, view: expected }]);
  });

  it("does NOT leak identity / ballot content present on the source", async () => {
    const d = deps();
    // Inject stray secret fields onto the source (forward-compat / untrusted).
    d.source.setSource(
      buildSource({
        voterId: "v-1",
        nationalId: "1234567890123",
        voteToken: "tok",
      } as never),
    );

    const result = await new RefreshResultsProjection(d).execute({ electionId: ELECTION, now: NOW });

    const json = JSON.stringify(result.unwrap().view);
    for (const banned of ["voterId", "nationalId", "voteToken"]) {
      expect(json).not.toContain(banned);
    }
  });

  it("is a no-op when results are not published yet (source null)", async () => {
    const d = deps();
    d.source.setSource(null);

    const result = await new RefreshResultsProjection(d).execute({ electionId: ELECTION, now: NOW });

    expect(result.isOk()).toBe(true);
    expect(result.unwrap().outcome).toBe("not-published");
    expect(result.unwrap().view).toBeNull();
    // Nothing fabricated / persisted / broadcast.
    expect(d.repository.saves).toBe(0);
    expect(d.cache.sets).toBe(0);
    expect(d.publisher.published).toHaveLength(0);
  });

  it("is idempotent — applying the same source twice yields an identical stored projection", async () => {
    const d = deps();
    d.source.setSource(buildSource());
    const uc = new RefreshResultsProjection(d);

    await uc.execute({ electionId: ELECTION, now: NOW });
    const first = await d.repository.findByElection(ELECTION);
    await uc.execute({ electionId: ELECTION, now: NOW });
    const second = await d.repository.findByElection(ELECTION);

    expect(second).toEqual(first);
  });

  it("never regresses to an older publishedAt (monotonicity guard)", async () => {
    const d = deps();
    const uc = new RefreshResultsProjection(d);

    // First: newer snapshot.
    d.source.setSource(buildSource({ publishedAt: "2026-06-25T18:00:00.000Z" }));
    await uc.execute({ electionId: ELECTION, now: NOW });
    const newer = await d.repository.findByElection(ELECTION);

    // Then: an OLDER publishedAt arrives (out-of-order event).
    d.source.setSource(buildSource({ publishedAt: "2026-06-25T17:00:00.000Z" }));
    const result = await uc.execute({ electionId: ELECTION, now: NOW });

    expect(result.unwrap().outcome).toBe("stale");
    // Stored snapshot is unchanged (no regression).
    expect(await d.repository.findByElection(ELECTION)).toEqual(newer);
  });
});
