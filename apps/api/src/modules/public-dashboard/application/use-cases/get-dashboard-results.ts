/**
 * GetDashboardResults — public read of an election's dashboard projection
 * (US-022.1). Cache-aside read path:
 *   1. read the {@link ResultsProjectionCache} — return on a hit;
 *   2. on a miss, read the durable {@link ResultsProjectionRepository};
 *   3. still `null` → fail closed with {@link ResultsNotAvailableError} (404);
 *   4. on a durable hit, WARM the cache, then return the projection.
 *
 * Returns the identity-free {@link PublicResultsView}. Orchestration only — no
 * projection logic (that lives in the domain `PublicResultsProjector`). Pure
 * TypeScript — no framework / IO imports.
 */
import { AppError, Result, ok, err } from "../../../../core/domain";
import type { PublicResultsView } from "../../domain";
import { ResultsNotAvailableError } from "../errors";
import type { ResultsProjectionCache, ResultsProjectionRepository } from "../ports";

/** Request to read an election's public dashboard results. */
export interface GetDashboardResultsRequest {
  /** Election whose public projection to read. */
  readonly electionId: string;
}

/** Collaborators required by {@link GetDashboardResults}. */
export interface GetDashboardResultsDeps {
  /** Cache-aside tier (read first, warmed on a durable hit). */
  readonly cache: ResultsProjectionCache;
  /** Durable projection store (read on a cache miss). */
  readonly repository: ResultsProjectionRepository;
}

/** Use case: read an election's public dashboard projection (US-022.1). */
export class GetDashboardResults {
  constructor(private readonly deps: GetDashboardResultsDeps) {}

  async execute(
    request: GetDashboardResultsRequest,
  ): Promise<Result<PublicResultsView, AppError>> {
    const { electionId } = request;

    // 1. Cache-aside read — return on a hit.
    const cached = await this.deps.cache.get(electionId);
    if (cached !== null) {
      return ok(cached);
    }

    // 2. Cache miss — fall back to the durable store.
    const durable = await this.deps.repository.findByElection(electionId);
    if (durable === null) {
      // 3. Still nothing — fail closed (not published yet).
      return err(new ResultsNotAvailableError(undefined, { details: { electionId } }));
    }

    // 4. Durable hit — warm the cache, then return.
    await this.deps.cache.set(electionId, durable);
    return ok(durable);
  }
}
