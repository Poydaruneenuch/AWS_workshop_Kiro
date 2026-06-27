/**
 * GetResults — public read of an election's published results (US-014). Returns
 * the identity-free {@link PublishedResultsView} (governor + per-district
 * council totals + turnout/no-vote + universal-verifiability references), or
 * fails closed with {@link ResultsNotPublishedError} when the tally has not been
 * published yet.
 *
 * Orchestration only: a thin read over {@link TallyResultRepository}, which
 * returns results ONLY once the election is PUBLISHED. Pure TypeScript — no
 * framework / IO imports.
 */
import { AppError, Result, ok, err } from "../../../../core/domain";
import { ResultsNotPublishedError } from "../../domain";
import type { PublishedResultsView, TallyResultRepository } from "../ports";

/** Request to read an election's published results (public). */
export interface GetResultsRequest {
  /** Election whose results to read. */
  readonly electionId: string;
}

/** Collaborators required by {@link GetResults}. */
export interface GetResultsDeps {
  readonly results: TallyResultRepository;
}

/** Use case: read an election's published results (US-014, public). */
export class GetResults {
  constructor(private readonly deps: GetResultsDeps) {}

  async execute(request: GetResultsRequest): Promise<Result<PublishedResultsView, AppError>> {
    const view = await this.deps.results.findPublishedResults(request.electionId);
    if (view === null) {
      return err(
        new ResultsNotPublishedError(undefined, {
          details: { electionId: request.electionId },
        }),
      );
    }
    return ok(view);
  }
}
