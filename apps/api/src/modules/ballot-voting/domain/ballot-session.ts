/**
 * BallotSession — aggregate root for a voter's voting round in one election
 * (root: the Ballot). It is the consistency boundary for confirm immutability
 * (P-BV2) and one session per (voter, election) (DB unique, D3-8).
 *
 * State machine (ballot-session-status.ts):
 *   DRAFT → CONFIRMED        (CONFIRMED is terminal and immutable)
 *
 * Transitions are total and return {@link Result}; they never throw
 * (corrections.md). Key invariants:
 *   - `confirm` is idempotent: the first confirm generates the receipt tracking
 *     id and records `voting.ballot.confirmed` + `voting.receipt.issued`; later
 *     confirms are no-ops that return ok and keep the SAME receipt (P-BV2).
 *   - once CONFIRMED, `select` is rejected (BallotAlreadyConfirmedError) and the
 *     session never mutates or regresses to DRAFT (P-BV2).
 *
 * Deterministic: callers pass `now` (a Clock value). Pure TypeScript — no
 * framework / IO imports (uses `node:crypto` only via TrackingIdentifier).
 */

import { AggregateRoot } from "../../../core/domain";
import { Result, ok, err } from "../../../core/domain";
import { AppError } from "../../../core/domain";

import { BallotSelectionRules, type BallotSelection } from "./ballot-selection-rules";
import { BallotSessionStatus } from "./ballot-session-status";
import { BallotAlreadyConfirmedError } from "./errors";
import { BallotConfirmedEvent } from "./events/ballot-confirmed.event";
import { ReceiptIssuedEvent } from "./events/receipt-issued.event";
import { CandidateRef } from "./value-objects/candidate-ref";
import { TrackingIdentifier } from "./value-objects/tracking-identifier";

/** An empty selection — zero picks, no abstain — the DRAFT starting point. */
const EMPTY_SELECTION: BallotSelection = Object.freeze({
  governorPicks: Object.freeze([]) as readonly CandidateRef[],
  councilPicks: Object.freeze([]) as readonly CandidateRef[],
  govNoVote: false,
  councilNoVote: false,
});

/** Fields needed to start a new draft ballot session. */
export interface DraftInput {
  /** Aggregate identifier (ballot session id). */
  readonly id: string;
  /** Voter the session belongs to. */
  readonly voterId: string;
  /** Election the session belongs to. */
  readonly electionId: string;
  /** District the session belongs to (snapshot). */
  readonly districtCode: string;
  /** COUNCIL seat count for the district (1–3). */
  readonly seatCount: number;
  /** When the session was created. */
  readonly createdAt: Date;
}

/** Aggregate root for a voter's ballot session. */
export class BallotSession extends AggregateRoot<string> {
  private _status: BallotSessionStatus;
  private readonly _voterId: string;
  private readonly _electionId: string;
  private readonly _districtCode: string;
  private readonly _seatCount: number;
  private _selection: BallotSelection;
  private readonly _createdAt: Date;
  private _confirmedAt: Date | null;
  private _receiptRef: TrackingIdentifier | null;

  private constructor(input: {
    id: string;
    voterId: string;
    electionId: string;
    districtCode: string;
    seatCount: number;
    status: BallotSessionStatus;
    selection: BallotSelection;
    createdAt: Date;
    confirmedAt: Date | null;
    receiptRef: TrackingIdentifier | null;
  }) {
    super(input.id);
    this._voterId = input.voterId;
    this._electionId = input.electionId;
    this._districtCode = input.districtCode;
    this._seatCount = input.seatCount;
    this._status = input.status;
    this._selection = input.selection;
    this._createdAt = new Date(input.createdAt.getTime());
    this._confirmedAt = input.confirmedAt === null ? null : new Date(input.confirmedAt.getTime());
    this._receiptRef = input.receiptRef;
  }

  /** Starts a new session in {@link BallotSessionStatus.DRAFT} with no picks. */
  static draft(input: DraftInput): BallotSession {
    return new BallotSession({
      id: input.id,
      voterId: input.voterId,
      electionId: input.electionId,
      districtCode: input.districtCode,
      seatCount: input.seatCount,
      status: BallotSessionStatus.DRAFT,
      selection: EMPTY_SELECTION,
      createdAt: input.createdAt,
      confirmedAt: null,
      receiptRef: null,
    });
  }

  /** Rehydrates a session from persisted state (records no events). */
  static rehydrate(input: {
    id: string;
    voterId: string;
    electionId: string;
    districtCode: string;
    seatCount: number;
    status: BallotSessionStatus;
    selection?: BallotSelection;
    createdAt: Date;
    confirmedAt?: Date | null;
    receiptRef?: TrackingIdentifier | null;
  }): BallotSession {
    return new BallotSession({
      id: input.id,
      voterId: input.voterId,
      electionId: input.electionId,
      districtCode: input.districtCode,
      seatCount: input.seatCount,
      status: input.status,
      selection: input.selection ?? EMPTY_SELECTION,
      createdAt: input.createdAt,
      confirmedAt: input.confirmedAt ?? null,
      receiptRef: input.receiptRef ?? null,
    });
  }

  /** Current status. */
  get status(): BallotSessionStatus {
    return this._status;
  }

  /** Voter the session belongs to. */
  get voterId(): string {
    return this._voterId;
  }

  /** Election the session belongs to. */
  get electionId(): string {
    return this._electionId;
  }

  /** District the session belongs to. */
  get districtCode(): string {
    return this._districtCode;
  }

  /** COUNCIL seat count for the district. */
  get seatCount(): number {
    return this._seatCount;
  }

  /** Current selection (zero picks / no abstain until set via {@link select}). */
  get selection(): BallotSelection {
    return this._selection;
  }

  /** When the session was created. */
  get createdAt(): Date {
    return new Date(this._createdAt.getTime());
  }

  /** When the session was confirmed, or `null` if still DRAFT. */
  get confirmedAt(): Date | null {
    return this._confirmedAt === null ? null : new Date(this._confirmedAt.getTime());
  }

  /** The opaque receipt tracking id, set on confirm; `null` while DRAFT. */
  get receiptRef(): TrackingIdentifier | null {
    return this._receiptRef;
  }

  /** Whether the session is confirmed (terminal). */
  isConfirmed(): boolean {
    return this._status === BallotSessionStatus.CONFIRMED;
  }

  /** Whether the session is still a draft. */
  isDraft(): boolean {
    return this._status === BallotSessionStatus.DRAFT;
  }

  /** All candidate ids picked across both ballots (for secrecy assertions). */
  allCandidateIds(): string[] {
    return [...this._selection.governorPicks, ...this._selection.councilPicks].map((c) => c.candidateId);
  }

  /**
   * Records the voter's selections while DRAFT, validating them against
   * {@link BallotSelectionRules}. Rejected (without mutation) once CONFIRMED —
   * the ballot is immutable after confirmation (P-BV2).
   */
  select(selection: BallotSelection): Result<void, AppError> {
    if (this._status === BallotSessionStatus.CONFIRMED) {
      return err(
        new BallotAlreadyConfirmedError("ไม่สามารถแก้ไขตัวเลือกหลังยืนยันบัตรแล้ว", {
          details: { ballotSessionId: this.id },
        }),
      );
    }
    const validation = BallotSelectionRules.validate(selection, this._seatCount);
    if (validation.isErr()) {
      return err(validation.unwrapErr());
    }
    this._selection = {
      governorPicks: [...selection.governorPicks],
      councilPicks: [...selection.councilPicks],
      govNoVote: selection.govNoVote,
      councilNoVote: selection.councilNoVote,
    };
    return ok(undefined);
  }

  /**
   * Confirms and seals the ballot (DRAFT → CONFIRMED). Idempotent: the first
   * confirm validates the current selection, generates the opaque receipt
   * tracking id, and records `voting.ballot.confirmed` + `voting.receipt.issued`.
   * A confirm on an already-CONFIRMED session is a no-op that returns ok and
   * keeps the same receipt — no event is re-recorded, no state regresses (P-BV2).
   */
  confirm(now?: Date): Result<TrackingIdentifier, AppError> {
    if (this._status === BallotSessionStatus.CONFIRMED) {
      // Idempotent: already confirmed — return the existing receipt unchanged.
      return ok(this._receiptRef as TrackingIdentifier);
    }

    const validation = BallotSelectionRules.validate(this._selection, this._seatCount);
    if (validation.isErr()) {
      return err(validation.unwrapErr());
    }

    const confirmedAt = now === undefined ? new Date() : new Date(now.getTime());
    const trackingId = TrackingIdentifier.generate();

    this._status = BallotSessionStatus.CONFIRMED;
    this._confirmedAt = confirmedAt;
    this._receiptRef = trackingId;

    this.addDomainEvent(new BallotConfirmedEvent(this.id, this._districtCode, confirmedAt));
    this.addDomainEvent(new ReceiptIssuedEvent(this.id, trackingId.value, confirmedAt));

    return ok(trackingId);
  }
}
