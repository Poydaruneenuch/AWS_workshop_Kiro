/**
 * SelectChoices — backs `POST /api/v1/ballot/selections` (US-008).
 *
 * Validates the voter's per-ballot choices against the pure
 * {@link BallotSelectionRules} (GOVERNOR ≤ 1, COUNCIL ≤ seatCount, abstain
 * mutually-exclusive with picks — P-BV1) using the seat count snapshotted on the
 * voter's {@link BallotSession}, then stores them as a *draft* via the
 * {@link BallotDraftPort}. Draft selections are ephemeral (Redis, TTL) — they
 * are not the confirmed ballot.
 *
 * Immutability (P-BV2): a session that is already CONFIRMED rejects any further
 * selection — {@link BallotAlreadyConfirmedError}. The session must already
 * exist (created by {@link LoadBallot}); otherwise {@link NotFoundError}.
 *
 * Orchestration only: depends solely on ports + the domain. Pure TypeScript —
 * no framework / IO imports.
 */

import type { Clock } from "@election/shared-types";

import { AppError, Result, ok, err } from "../../../../core/domain";
import { NotFoundError } from "../../../../core/domain";
import { BallotSelectionRules, BallotAlreadyConfirmedError } from "../../domain";
import type { BallotChoice, BallotDraftPort, BallotSessionRepository } from "../ports";
import { toBallotSelection } from "../support/selection-mapper";

import { BALLOT_FLOW_TOTAL_STEPS } from "./load-ballot";

/** Request to save a voter's draft selections. */
export interface SelectChoicesRequest {
  /** Voter making the selections (resolved from the session JWT). */
  readonly voterId: string;
  /** Election the selections belong to. */
  readonly electionId: string;
  /** Per-ballot choices (candidate ids + abstain flag). */
  readonly selections: readonly BallotChoice[];
}

/** Result of saving draft selections. */
export interface SelectChoicesResult {
  readonly ballotSessionId: string;
  readonly saved: true;
  readonly step: { readonly current: number; readonly total: number };
}

/** Collaborators required by {@link SelectChoices}. */
export interface SelectChoicesDeps {
  readonly sessions: BallotSessionRepository;
  readonly drafts: BallotDraftPort;
  readonly clock: Clock;
}

/** Use case: validate and store a voter's draft selections (US-008). */
export class SelectChoices {
  constructor(private readonly deps: SelectChoicesDeps) {}

  async execute(request: SelectChoicesRequest): Promise<Result<SelectChoicesResult, AppError>> {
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

    // Immutability: no edits after confirmation (P-BV2).
    if (session.isConfirmed()) {
      return err(
        new BallotAlreadyConfirmedError(undefined, { details: { ballotSessionId: session.id } }),
      );
    }

    // Map transport choices → domain selection, then apply the pure rules.
    const mapped = toBallotSelection(request.selections);
    if (mapped.isErr()) {
      return err(mapped.unwrapErr());
    }
    const validation = BallotSelectionRules.validate(mapped.unwrap(), session.seatCount);
    if (validation.isErr()) {
      return err(validation.unwrapErr());
    }

    // Persist as a draft (ephemeral) — not the confirmed ballot.
    await this.deps.drafts.save({
      ballotSessionId: session.id,
      choices: request.selections,
      savedAt: this.deps.clock.now().toISOString(),
    });

    return ok({
      ballotSessionId: session.id,
      saved: true,
      step: { current: 2, total: BALLOT_FLOW_TOTAL_STEPS },
    });
  }
}
