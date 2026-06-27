/**
 * VoteCastStatus — aggregate root tracking a single voter's vote cast in an
 * election and its reconciliation lifecycle (US-003 / US-004).
 *
 * It is the consistency boundary for the "one person, one vote" invariant: at
 * most one VoteCastStatus exists per `(voterId, electionId)` (enforced as a DB
 * unique constraint, D3-6) and at most one of those ever counts as a recorded
 * cast (CONFIRMED | RECONCILED) — correctness.md P-VR1.
 *
 * State machine (vote-cast-state.ts):
 *   PENDING_RECONCILIATION → CONFIRMED | RECONCILED | DUPLICATE_DETECTED
 *
 * Transitions are total and return {@link Result}; an illegal transition yields
 * an {@link InvalidVoteCastTransitionError} instead of throwing. Recording a
 * cast emits `registration.vote.cast-recorded`, pulled by the infrastructure
 * layer (transactional outbox).
 *
 * Deterministic: callers pass `now` (a Clock value); the aggregate never reads
 * system time. Pure TypeScript — no framework / IO imports.
 */

import { AggregateRoot } from "../../../core/domain";
import { Result, ok, err } from "../../../core/domain";
import { AppError } from "../../../core/domain";

import { InvalidVoteCastTransitionError } from "./errors";
import { VoteCastRecordedEvent } from "./events/vote-cast-recorded.event";
import { VoteCastState, isRecordedVoteCastState, isTerminalVoteCastState } from "./vote-cast-state";
import { VoteChannel } from "./vote-channel";

/** Fields shared by every VoteCastStatus factory. */
interface RecordInput {
  /** Aggregate identifier. */
  readonly id: string;
  /** Voter casting the vote. */
  readonly voterId: string;
  /** Election the cast belongs to. */
  readonly electionId: string;
  /** Channel the cast was recorded through. */
  readonly channel: VoteChannel;
  /** Idempotency token from `crypto.vote.submitted`, when present. */
  readonly voteToken?: string | null;
  /** When the cast was recorded. */
  readonly recordedAt: Date;
}

/** Aggregate root for a voter's vote-cast status in an election. */
export class VoteCastStatus extends AggregateRoot<string> {
  private _state: VoteCastState;
  private readonly _voterId: string;
  private readonly _electionId: string;
  private readonly _channel: VoteChannel;
  private readonly _voteToken: string | null;
  private readonly _recordedAt: Date;
  private _reconciledAt: Date | null;

  private constructor(
    id: string,
    voterId: string,
    electionId: string,
    channel: VoteChannel,
    state: VoteCastState,
    voteToken: string | null,
    recordedAt: Date,
    reconciledAt: Date | null,
  ) {
    super(id);
    this._voterId = voterId;
    this._electionId = electionId;
    this._channel = channel;
    this._state = state;
    this._voteToken = voteToken;
    this._recordedAt = new Date(recordedAt.getTime());
    this._reconciledAt = reconciledAt === null ? null : new Date(reconciledAt.getTime());
  }

  /**
   * Records a cast already CONFIRMED in real time (central polling reported no
   * prior booth cast). Emits `registration.vote.cast-recorded`.
   */
  static recordConfirmed(input: RecordInput): VoteCastStatus {
    return VoteCastStatus.record(input, VoteCastState.CONFIRMED);
  }

  /**
   * Records a cast as PENDING_RECONCILIATION (central polling unavailable →
   * fallback; D3-3). Emits `registration.vote.cast-recorded`. Reconciliation
   * later resolves it to RECONCILED or DUPLICATE_DETECTED.
   */
  static recordPending(input: RecordInput): VoteCastStatus {
    return VoteCastStatus.record(input, VoteCastState.PENDING_RECONCILIATION);
  }

  private static record(input: RecordInput, state: VoteCastState): VoteCastStatus {
    const voteToken = input.voteToken ?? null;
    const status = new VoteCastStatus(
      input.id,
      input.voterId,
      input.electionId,
      input.channel,
      state,
      voteToken,
      input.recordedAt,
      null,
    );
    status.addDomainEvent(
      new VoteCastRecordedEvent(
        input.id,
        {
          voterId: input.voterId,
          electionId: input.electionId,
          channel: input.channel,
          state,
          voteToken,
          recordedAt: status._recordedAt,
        },
        input.recordedAt,
      ),
    );
    return status;
  }

  /** Rehydrates a VoteCastStatus from persisted state (records no events). */
  static rehydrate(input: {
    id: string;
    voterId: string;
    electionId: string;
    channel: VoteChannel;
    state: VoteCastState;
    voteToken?: string | null;
    recordedAt: Date;
    reconciledAt?: Date | null;
  }): VoteCastStatus {
    return new VoteCastStatus(
      input.id,
      input.voterId,
      input.electionId,
      input.channel,
      input.state,
      input.voteToken ?? null,
      input.recordedAt,
      input.reconciledAt ?? null,
    );
  }

  /** Current state. */
  get state(): VoteCastState {
    return this._state;
  }

  /** Voter casting the vote. */
  get voterId(): string {
    return this._voterId;
  }

  /** Election the cast belongs to. */
  get electionId(): string {
    return this._electionId;
  }

  /** Channel the cast was recorded through. */
  get channel(): VoteChannel {
    return this._channel;
  }

  /** Idempotency token, or `null`. */
  get voteToken(): string | null {
    return this._voteToken;
  }

  /** When the cast was recorded. */
  get recordedAt(): Date {
    return new Date(this._recordedAt.getTime());
  }

  /** When the cast was reconciled, or `null` if not reconciled. */
  get reconciledAt(): Date | null {
    return this._reconciledAt === null ? null : new Date(this._reconciledAt.getTime());
  }

  /** Whether the cast counts as a single recorded valid cast (CONFIRMED | RECONCILED). */
  isRecordedCast(): boolean {
    return isRecordedVoteCastState(this._state);
  }

  /** Whether the cast is awaiting reconciliation. */
  isPending(): boolean {
    return this._state === VoteCastState.PENDING_RECONCILIATION;
  }

  /** Whether the cast is in a terminal state. */
  isTerminal(): boolean {
    return isTerminalVoteCastState(this._state);
  }

  /**
   * PENDING_RECONCILIATION → CONFIRMED. Confirms a pending cast in real time
   * (no reconciliation needed after all).
   */
  confirm(now?: Date): Result<void, AppError> {
    return this.resolve(VoteCastState.CONFIRMED, "confirm", now);
  }

  /**
   * PENDING_RECONCILIATION → RECONCILED. Reconciliation found no conflicting
   * booth cast; the cast is valid.
   */
  reconcileConfirmed(now?: Date): Result<void, AppError> {
    return this.resolve(VoteCastState.RECONCILED, "reconcileConfirmed", now);
  }

  /**
   * PENDING_RECONCILIATION → DUPLICATE_DETECTED. Reconciliation found a
   * conflicting booth cast — a double-vote attempt.
   */
  markDuplicate(now?: Date): Result<void, AppError> {
    return this.resolve(VoteCastState.DUPLICATE_DETECTED, "markDuplicate", now);
  }

  private resolve(target: VoteCastState, action: string, now?: Date): Result<void, AppError> {
    if (this._state !== VoteCastState.PENDING_RECONCILIATION) {
      return err(
        new InvalidVoteCastTransitionError(`ไม่สามารถ ${action} (→ ${target}) จากสถานะ ${this._state}`, {
          details: { action, from: this._state, to: target },
        }),
      );
    }
    this._state = target;
    this._reconciledAt = now === undefined ? new Date() : new Date(now.getTime());
    return ok(undefined);
  }
}
