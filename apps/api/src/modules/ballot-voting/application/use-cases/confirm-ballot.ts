/**
 * ConfirmBallot — backs `POST /api/v1/ballot/confirm` (US-008/US-009).
 *
 * Confirms and submits the voter's ballot, transitioning the
 * {@link BallotSession} DRAFT → CONFIRMED (terminal, P-BV2) and issuing an
 * opaque {@link VotingReceipt}. The flow:
 *   1. idempotency — an already-CONFIRMED session returns its EXISTING receipt,
 *      with no re-validation, re-seal, re-publish, or state change (P-BV2);
 *   2. re-check the poll window (D3-4) — {@link PollClosedError} if it closed
 *      while the voter was filling the ballot;
 *   3. validate the draft selections (P-BV1) — {@link NoSelectionPendingError}
 *      when there is no draft;
 *   4. confirm the session (generates the receipt tracking id + records the
 *      `voting.ballot.confirmed` / `voting.receipt.issued` domain events);
 *   5. persist the session (DRAFT → CONFIRMED) then issue the receipt via an
 *      insert-or-ignore on `unique(ballotSessionId)` — the concurrency gate: a
 *      racing request that loses the insert replays the winner's receipt
 *      idempotently (P-BV2) instead of double-sealing or surfacing a 500;
 *   6. on winning the gate, seal the selections ({@link SealedBallotRepository})
 *      and hand them to the {@link BallotConfirmationConsumerPort} (vote-crypto;
 *      Noop stub for now), publish the events, drop the draft, and audit — with
 *      NO ballot content in the receipt or audit (P-BV3).
 *
 * Orchestration only: depends solely on ports + the domain. Pure TypeScript —
 * no framework / IO imports.
 */

import type { AuditWriter, Clock, EventBus } from "@election/shared-types";
import { ActorType } from "@election/shared-types";

import { AppError, Result, ok, err } from "../../../../core/domain";
import { NotFoundError } from "../../../../core/domain";
import { BallotSession, BallotSessionStatus, TrackingIdentifier, VotingReceipt } from "../../domain";
import type { VotingReceiptView } from "../../domain";
import { PollClosedError, NoSelectionPendingError } from "../errors";
import type {
  BallotConfirmationConsumerPort,
  BallotDraftPort,
  BallotSessionRepository,
  ElectionConfigQueryPort,
  SealedBallotRepository,
  VotingReceiptRepository,
} from "../ports";
import { toEventEnvelope } from "../support/event-envelope";
import { toBallotSelection } from "../support/selection-mapper";

import { BALLOT_FLOW_TOTAL_STEPS } from "./load-ballot";

/** Request to confirm and submit a voter's ballot. */
export interface ConfirmBallotRequest {
  /** Voter confirming (resolved from the session JWT). */
  readonly voterId: string;
  /** Election the ballot belongs to. */
  readonly electionId: string;
}

/** Result of confirming a ballot (or replaying an already-confirmed one). */
export interface ConfirmBallotResult {
  readonly ballotSessionId: string;
  readonly status: BallotSessionStatus;
  /** Opaque receipt projection — `{ trackingId, confirmedAt }` only (P-BV3). */
  readonly receipt: VotingReceiptView;
  /** True when this call replayed an already-confirmed session (idempotent). */
  readonly idempotent: boolean;
  readonly step: { readonly current: number; readonly total: number };
}

/** Collaborators required by {@link ConfirmBallot}. */
export interface ConfirmBallotDeps {
  readonly electionConfig: ElectionConfigQueryPort;
  readonly sessions: BallotSessionRepository;
  readonly drafts: BallotDraftPort;
  readonly sealedBallots: SealedBallotRepository;
  readonly receipts: VotingReceiptRepository;
  readonly confirmationConsumer: BallotConfirmationConsumerPort;
  readonly eventBus: EventBus;
  readonly auditWriter: AuditWriter;
  readonly clock: Clock;
}

/** Use case: confirm a ballot, seal it, and issue a receipt (US-008/009). */
export class ConfirmBallot {
  constructor(private readonly deps: ConfirmBallotDeps) {}

  async execute(request: ConfirmBallotRequest): Promise<Result<ConfirmBallotResult, AppError>> {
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

    // (1) Idempotent replay — already confirmed: return the existing receipt, no side effects (P-BV2).
    if (session.isConfirmed()) {
      return ok(this.replay(session, await this.deps.receipts.findByBallotSession(session.id)));
    }

    // (2) Re-check the poll window — it may have closed mid-session (D3-4).
    const now = this.deps.clock.now();
    const poll = await this.deps.electionConfig.getPollStatus(request.electionId, now);
    if (!poll.isVotingOpen) {
      return err(
        new PollClosedError(undefined, {
          details: { electionId: request.electionId, state: poll.state },
        }),
      );
    }

    // (3) There must be draft selections to confirm.
    const draft = await this.deps.drafts.get(session.id);
    if (draft === null) {
      return err(
        new NoSelectionPendingError(undefined, { details: { ballotSessionId: session.id } }),
      );
    }

    // (4) Load + validate the selections into the aggregate, then confirm it.
    const mapped = toBallotSelection(draft.choices);
    if (mapped.isErr()) {
      return err(mapped.unwrapErr());
    }
    const selected = session.select(mapped.unwrap());
    if (selected.isErr()) {
      return err(selected.unwrapErr());
    }
    const confirmed = session.confirm(now);
    if (confirmed.isErr()) {
      return err(confirmed.unwrapErr());
    }
    const trackingId = confirmed.unwrap();
    const confirmedAt = session.confirmedAt ?? now;

    // (5) Persist the confirmed session (DRAFT → CONFIRMED).
    await this.deps.sessions.save(session);

    // (6) Seal the selections and hand them to vote-crypto (Noop stub / real
    //     consumer). Done BEFORE issuing the receipt so the durable receipt
    //     locator (= voteToken, MJ-4) can be adopted as the receipt's tracking
    //     id (US-015). Both the seal and the hand-off are idempotent (the seal
    //     overwrites; the voteToken is deterministic and SubmitEncryptedVote is
    //     idempotent), so a racing confirm that later loses the receipt gate
    //     re-runs them harmlessly — exactly one durable encrypted vote results.
    const sealed = {
      ballotSessionId: session.id,
      electionId: session.electionId,
      districtCode: session.districtCode,
      choices: draft.choices,
      sealedAt: confirmedAt.toISOString(),
    };
    await this.deps.sealedBallots.save(sealed);
    const handoff = await this.deps.confirmationConsumer.acceptConfirmedBallot(sealed);

    // (7) MJ-4 (US-015): adopt the durable locator as the receipt's tracking id
    //     when the consumer returns one; otherwise keep the opaque generated id
    //     (backward-compatible — e.g. the Noop stub returns void).
    let effectiveTrackingId = trackingId;
    if (
      typeof handoff === "object" &&
      handoff !== null &&
      typeof handoff.trackingId === "string" &&
      handoff.trackingId.length > 0
    ) {
      const durable = TrackingIdentifier.create(handoff.trackingId);
      if (durable.isOk()) {
        effectiveTrackingId = durable.unwrap();
      }
    }

    // (8) Issue the receipt (with the effective tracking id) and use its
    //     `unique(ballotSessionId)` insert as the concurrency gate (P-BV2). When
    //     two requests race and both load the same DRAFT, exactly one wins this
    //     insert; the loser replays the winner's receipt idempotently instead of
    //     re-publishing / re-draining the draft / re-auditing or 500-ing.
    const receipt = VotingReceipt.issue(session, effectiveTrackingId, confirmedAt);
    const inserted = await this.deps.receipts.insertIfAbsent(receipt);
    if (!inserted.inserted) {
      return ok(this.replay(session, inserted.current));
    }

    // (9) Publish the recorded domain events (voting.ballot.confirmed / voting.receipt.issued).
    for (const event of session.pullDomainEvents()) {
      await this.deps.eventBus.publish(toEventEnvelope(event));
    }

    // (10) The draft is consumed — drop it.
    await this.deps.drafts.delete(session.id);

    // (11) Audit — never records choices (secrecy).
    await this.deps.auditWriter.record({
      actorType: ActorType.VOTER,
      action: "BallotConfirmed",
      entityRef: request.electionId,
      metadata: { ballotSessionId: session.id, districtCode: session.districtCode },
    });
    await this.deps.auditWriter.record({
      actorType: ActorType.VOTER,
      action: "ReceiptIssued",
      entityRef: request.electionId,
      metadata: { ballotSessionId: session.id, trackingId: effectiveTrackingId.value },
    });

    return ok({
      ballotSessionId: session.id,
      status: session.status,
      receipt: receipt.toView(),
      idempotent: false,
      step: { current: 4, total: BALLOT_FLOW_TOTAL_STEPS },
    });
  }

  /** Builds the idempotent result for an already-confirmed session. */
  private replay(session: BallotSession, receipt: VotingReceipt | null): ConfirmBallotResult {
    const view: VotingReceiptView =
      receipt !== null
        ? receipt.toView()
        : {
            trackingId: session.receiptRef?.value ?? "",
            confirmedAt: (session.confirmedAt ?? session.createdAt).toISOString(),
          };
    return {
      ballotSessionId: session.id,
      status: session.status,
      receipt: view,
      idempotent: true,
      step: { current: 4, total: BALLOT_FLOW_TOTAL_STEPS },
    };
  }
}
