/**
 * GetReceipt — backs `GET /api/v1/ballot/receipt?electionId=` (US-009).
 *
 * Returns the voter's voting receipt for an election: the opaque tracking id and
 * the confirmation instant only — NEVER any ballot content (P-BV3). Returns
 * {@link NotFoundError} when the voter has no confirmed ballot / no receipt yet.
 *
 * Orchestration only: depends solely on ports + the domain. Pure TypeScript —
 * no framework / IO imports.
 */

import { AppError, Result, ok, err } from "../../../../core/domain";
import { NotFoundError } from "../../../../core/domain";
import type { VotingReceiptView } from "../../domain";
import type { BallotSessionRepository, VotingReceiptRepository } from "../ports";

/** Request to read a voter's receipt. */
export interface GetReceiptRequest {
  /** Voter requesting their receipt (resolved from the session JWT). */
  readonly voterId: string;
  /** Election the receipt belongs to. */
  readonly electionId: string;
}

/** Result of reading a receipt — the secrecy-safe projection (P-BV3). */
export type GetReceiptResult = VotingReceiptView;

/** Collaborators required by {@link GetReceipt}. */
export interface GetReceiptDeps {
  readonly sessions: BallotSessionRepository;
  readonly receipts: VotingReceiptRepository;
}

/** Use case: read a voter's opaque voting receipt (US-009). */
export class GetReceipt {
  constructor(private readonly deps: GetReceiptDeps) {}

  async execute(request: GetReceiptRequest): Promise<Result<GetReceiptResult, AppError>> {
    const session = await this.deps.sessions.findByVoterAndElection(
      request.voterId,
      request.electionId,
    );
    if (session === null || !session.isConfirmed()) {
      return err(
        new NotFoundError("ยังไม่มีหลักฐานการลงคะแนนสำหรับการเลือกตั้งนี้", {
          details: { voterId: request.voterId, electionId: request.electionId },
        }),
      );
    }

    const receipt = await this.deps.receipts.findByBallotSession(session.id);
    if (receipt === null) {
      return err(
        new NotFoundError("ยังไม่มีหลักฐานการลงคะแนนสำหรับการเลือกตั้งนี้", {
          details: { ballotSessionId: session.id },
        }),
      );
    }

    return ok(receipt.toView());
  }
}
