/**
 * Unit tests — GetDashboardResults use case (US-022.1).
 *
 * Covers the cache-aside read path: cache hit (no durable read), cache miss +
 * durable hit (warms cache), and the fail-closed 404 path
 * (ResultsNotAvailableError) when neither tier has a projection. Runs in the
 * `unit` Vitest project.
 */
import { describe, expect, it } from "vitest";

import { PublicResultsProjector, type PublicResultsView } from "../../domain";
import { GetDashboardResults } from "../use-cases/get-dashboard-results";
import {
  buildSource,
  ELECTION,
  InMemoryProjectionCache,
  InMemoryProjectionRepository,
} from "./fakes";

const LAST_UPDATED = "2026-06-25T19:30:00.000Z";

function view(): PublicResultsView {
  return PublicResultsProjector.project(buildSource(), { lastUpdatedAt: LAST_UPDATED });
}

describe("GetDashboardResults", () => {
  it("returns the cached projection on a hit without touching the durable store", async () => {
    const cache = new InMemoryProjectionCache();
    const repository = new InMemoryProjectionRepository();
    await cache.set(ELECTION, view());

    const result = await new GetDashboardResults({ cache, repository }).execute({
      electionId: ELECTION,
    });

    expect(result.isOk()).toBe(true);
    expect(result.unwrap().electionId).toBe(ELECTION);
    expect(repository.saves).toBe(0);
    // Durable store was never read (it has nothing seeded, yet we got a hit).
    expect(await repository.findByElection(ELECTION)).toBeNull();
  });

  it("falls back to the durable store on a miss and warms the cache", async () => {
    const cache = new InMemoryProjectionCache();
    const repository = new InMemoryProjectionRepository();
    repository.seed(view());

    const result = await new GetDashboardResults({ cache, repository }).execute({
      electionId: ELECTION,
    });

    expect(result.isOk()).toBe(true);
    expect(result.unwrap().electionId).toBe(ELECTION);
    // Cache was warmed with the durable projection.
    expect(cache.sets).toBe(1);
    expect(cache.peek(ELECTION)).toEqual(view());
  });

  it("fails closed with ResultsNotAvailableError (404) when neither tier has it", async () => {
    const cache = new InMemoryProjectionCache();
    const repository = new InMemoryProjectionRepository();

    const result = await new GetDashboardResults({ cache, repository }).execute({
      electionId: ELECTION,
    });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().constructor.name).toBe("ResultsNotAvailableError");
    expect(result.unwrapErr().code).toBe("NOT_FOUND");
    expect(result.unwrapErr().details).toEqual({ electionId: ELECTION });
  });
});
