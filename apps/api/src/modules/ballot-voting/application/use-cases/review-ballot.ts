/**
 * ReviewBallot — backs `GET /api/v1/ballot/review?electionId=` (US-008).
 *
 * Reads the voter's draft selections and projects a human-readable summary for
 * the confirm step: per ballot, either the chosen candidates (enriched with
 * their number/name via {@link ElectionConfigQueryPort}) or `"NO_VOTE"` when the
 * voter abstained. This is pre-confirm review data, not a receipt — the receipt
 * never carries ballot content (P-BV3).
 *
 * Requires an existing session ({@link NotFoundError} otherwise) and a saved
 * draft ({@link NoSelectionPendingError} otherwise).
 *
 * Orchestration only: depends solely on ports + the domain. Pure TypeScript —
 * no framework / IO imports.
 */

import { AppError, Result, ok, err } from "../../../../core/domain";
import { NotFoundError } from "../../../../core/domain";
import type { BallotKind } from "../../domain";
import { NoSelectionPendingError } from "../errors";
import type {
  BallotDraftPort,
  BallotSessionRepository,
  CandidateView,
  ElectionConfigQueryPort,
} from "../ports";

import { BALLOT_FLOW_TOTAL_STEPS } from "./load-ballot";

/** A chosen candidate as shown on the review summary. */
export interface ChosenCandidate {
  readonly candidateId: string;
  readonly number: number;
  readonly name: string;
}

/** The abstain marker used in the review summary. */
export const NO_VOTE = "NO_VOTE" as const;

/** One ballot's review line: the chosen candidates, or an explicit abstain. */
export interface BallotSummary {
  readonly kind: BallotKind;
  readonly chosen: readonly ChosenCandidate[] | typeof NO_VOTE;
}

/** Request to review a voter's draft selections. */
export interface ReviewBallotRequest {
  /** Voter reviewing (resolved from the session JWT). */
  readonly voterId: string;
  /** Election the draft belongs to. */
  readonly electionId: string;
}

/** Result of reviewing draft selections. */
export interface ReviewBallotResult {
  readonly ballotSessionId: string;
  readonly summary: readonly BallotSummary[];
  readonly step: { readonly current: number; readonly total: number };
}

/** Collaborators required by {@link ReviewBallot}. */
export interface ReviewBallotDeps {
  readonly sessions: BallotSessionRepository;
  readonly drafts: BallotDraftPort;
  readonly electionConfig: ElectionConfigQueryPort;
}

/** Use case: summarize a voter's draft selections before confirm (US-008). */
export class ReviewBallot {
  constructor(private readonly deps: ReviewBallotDeps) {}

  async execute(request: ReviewBallotRequest): Promise<Result<ReviewBallotResult, AppError>> {
    const session = await this.deps.sessions.findByVoterAndElection(
      request.voterId,
      request.electionId,
    );
    if (session === null) {
      return err(
        new NotFoundError("ไม่พบรอบการลงคะแนน กรุณาโหลดบัตรก่อน", {
          details: { voterId: request.voterId, electionId: request.electionId },
        }),
      );
    }

    const draft = await this.deps.drafts.get(session.id);
    if (draft === null) {
      return err(
        new NoSelectionPendingError(undefined, { details: { ballotSessionId: session.id } }),
      );
    }

    // Enrich picks with number/name for display (pre-confirm review only).
    const candidates = await this.deps.electionConfig.getCandidates(session.districtCode);
    const byId = new Map<string, CandidateView>(candidates.map((c) => [c.candidateId, c]));

    const summary: BallotSummary[] = draft.choices.map((choice) => ({
      kind: choice.kind,
      chosen: choice.noVote
        ? NO_VOTE
        : choice.candidateIds.map((candidateId) => {
            const candidate = byId.get(candidateId);
            return {
              candidateId,
              number: candidate?.number ?? 0,
              name: candidate?.name ?? "",
            };
          }),
    }));

    return ok({
      ballotSessionId: session.id,
      summary,
      step: { current: 3, total: BALLOT_FLOW_TOTAL_STEPS },
    });
  }
}
