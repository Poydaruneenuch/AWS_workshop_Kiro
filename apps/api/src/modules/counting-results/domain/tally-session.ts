/**
 * TallySession — aggregate root for one election's counting round (US-013). It
 * is the consistency boundary for the count lifecycle and governs the result
 * entities ({@link TallyResult}, {@link DistrictResult}) and the trustee
 * {@link KeyShareSubmission}s.
 *
 * State machine (tally-session-state.ts):
 *   READY → COLLECTING_SHARES → DECRYPTED → PUBLISHED   (PUBLISHED terminal)
 *
 * Transitions are total and return {@link Result}; they never throw
 * (corrections.md). Key invariants:
 *   - monotonic: a session never regresses to an earlier state, and PUBLISHED
 *     admits no further transitions (illegal edges → ConflictError);
 *   - no-decrypt-before-close + threshold: `markDecrypted` is rejected unless
 *     the poll has closed AND `partialsCollected >= threshold.k` — fail-closed
 *     via {@link canDecrypt} (US-013.1 / US-013.3, P-CR3);
 *   - `markDecrypted` records `counting.votes.tallied`; `markPublished` records
 *     `counting.results.published` (payloads `{ electionId, … }`, no identity).
 *
 * Deterministic: callers pass `now` (a Clock value). Pure TypeScript — no
 * framework / IO imports.
 */
import { AggregateRoot } from "../../../core/domain";
import { Result, ok, err } from "../../../core/domain";
import { AppError, ConflictError } from "../../../core/domain";

import { ClosedPollRequiredError, ThresholdNotMetError } from "./errors";
import { ResultsPublishedEvent } from "./events/results-published.event";
import { VotesTalliedEvent } from "./events/votes-tallied.event";
import { canDecrypt } from "./services/decryption-guard";
import {
  TallySessionState,
  canTransitionTallySessionState,
} from "./tally-session-state";
import { Threshold } from "./value-objects/threshold";

/** Fields needed to start a new tally session (READY). */
export interface TallySessionReadyInput {
  /** Aggregate identifier (tally session id). */
  readonly id: string;
  /** Election the session counts. */
  readonly electionId: string;
  /** The `k`-of-`n` threshold for this election's key. */
  readonly threshold: Threshold;
  /** When the session was created / set READY. */
  readonly createdAt: Date;
  /** Optional encrypted-vote log root snapshot (set at tally time if omitted). */
  readonly merkleRoot?: string;
}

/** Fields needed to rehydrate a tally session from persisted state. */
export interface TallySessionRehydrateInput {
  readonly id: string;
  readonly electionId: string;
  readonly threshold: Threshold;
  readonly state: TallySessionState;
  readonly createdAt: Date;
  readonly merkleRoot?: string | null;
  readonly decryptedAt?: Date | null;
  readonly publishedAt?: Date | null;
}

/** Inputs to {@link TallySession.markDecrypted} — the decrypt precondition. */
export interface MarkDecryptedInput {
  /** When the tally (threshold decryption) completed. */
  readonly now: Date;
  /** Whether the poll has closed (no-decrypt-before-close guard). */
  readonly pollClosed: boolean;
  /** Number of distinct trustee partial decryptions collected. */
  readonly partialsCollected: number;
  /** Encrypted-vote log root snapshot the tally was computed over. */
  readonly merkleRoot?: string;
}

/** Aggregate root for an election's counting round. */
export class TallySession extends AggregateRoot<string> {
  private readonly _electionId: string;
  private readonly _threshold: Threshold;
  private _state: TallySessionState;
  private _merkleRoot: string | null;
  private readonly _createdAt: Date;
  private _decryptedAt: Date | null;
  private _publishedAt: Date | null;

  private constructor(input: {
    id: string;
    electionId: string;
    threshold: Threshold;
    state: TallySessionState;
    merkleRoot: string | null;
    createdAt: Date;
    decryptedAt: Date | null;
    publishedAt: Date | null;
  }) {
    super(input.id);
    this._electionId = input.electionId;
    this._threshold = input.threshold;
    this._state = input.state;
    this._merkleRoot = input.merkleRoot;
    this._createdAt = new Date(input.createdAt.getTime());
    this._decryptedAt = input.decryptedAt === null ? null : new Date(input.decryptedAt.getTime());
    this._publishedAt = input.publishedAt === null ? null : new Date(input.publishedAt.getTime());
  }

  /** Starts a new session in {@link TallySessionState.READY}. */
  static ready(input: TallySessionReadyInput): TallySession {
    return new TallySession({
      id: input.id,
      electionId: input.electionId,
      threshold: input.threshold,
      state: TallySessionState.READY,
      merkleRoot: input.merkleRoot ?? null,
      createdAt: input.createdAt,
      decryptedAt: null,
      publishedAt: null,
    });
  }

  /** Rehydrates a session from persisted state (records no events). */
  static rehydrate(input: TallySessionRehydrateInput): TallySession {
    return new TallySession({
      id: input.id,
      electionId: input.electionId,
      threshold: input.threshold,
      state: input.state,
      merkleRoot: input.merkleRoot ?? null,
      createdAt: input.createdAt,
      decryptedAt: input.decryptedAt ?? null,
      publishedAt: input.publishedAt ?? null,
    });
  }

  /** Election the session counts. */
  get electionId(): string {
    return this._electionId;
  }

  /** The `k`-of-`n` threshold for this election. */
  get threshold(): Threshold {
    return this._threshold;
  }

  /** Current lifecycle state. */
  get state(): TallySessionState {
    return this._state;
  }

  /** Encrypted-vote log root snapshot, or `null` until set. */
  get merkleRoot(): string | null {
    return this._merkleRoot;
  }

  /** When the session was created / set READY. */
  get createdAt(): Date {
    return new Date(this._createdAt.getTime());
  }

  /** When the tally was decrypted, or `null`. */
  get decryptedAt(): Date | null {
    return this._decryptedAt === null ? null : new Date(this._decryptedAt.getTime());
  }

  /** When the results were published, or `null`. */
  get publishedAt(): Date | null {
    return this._publishedAt === null ? null : new Date(this._publishedAt.getTime());
  }

  /**
   * Whether decryption may proceed given the close + threshold preconditions.
   * Pure projection over {@link canDecrypt} using this session's threshold `k`
   * (US-013.1 / US-013.3, P-CR3).
   */
  canDecrypt(input: { pollClosed: boolean; partialsCollected: number }): boolean {
    return canDecrypt({
      pollClosed: input.pollClosed,
      partialsCollected: input.partialsCollected,
      threshold: this._threshold.k,
    });
  }

  /**
   * Moves the session into {@link TallySessionState.COLLECTING_SHARES} as
   * trustee key shares arrive. Idempotent once collecting (re-entrant). Rejected
   * (ConflictError) once the tally has been decrypted/published (no regression).
   */
  collectShare(): Result<void, AppError> {
    if (this._state === TallySessionState.COLLECTING_SHARES) {
      return ok(undefined); // already collecting — idempotent.
    }
    if (!canTransitionTallySessionState(this._state, TallySessionState.COLLECTING_SHARES)) {
      return err(this.illegalTransition(TallySessionState.COLLECTING_SHARES));
    }
    this._state = TallySessionState.COLLECTING_SHARES;
    return ok(undefined);
  }

  /**
   * Threshold-decrypts the tally (COLLECTING_SHARES → DECRYPTED) and records
   * `counting.votes.tallied`. Fail-closed: rejected with
   * {@link ClosedPollRequiredError} if the poll is still open, or
   * {@link ThresholdNotMetError} if fewer than `threshold.k` partials were
   * collected (P-CR3). Rejected (ConflictError) from any state other than
   * COLLECTING_SHARES (no skip / no regression).
   */
  markDecrypted(input: MarkDecryptedInput): Result<void, AppError> {
    if (!canTransitionTallySessionState(this._state, TallySessionState.DECRYPTED)) {
      return err(this.illegalTransition(TallySessionState.DECRYPTED));
    }
    if (!input.pollClosed) {
      return err(
        new ClosedPollRequiredError(undefined, { details: { electionId: this._electionId } }),
      );
    }
    if (!this._threshold.isMetBy(input.partialsCollected)) {
      return err(
        new ThresholdNotMetError(undefined, {
          details: {
            electionId: this._electionId,
            required: this._threshold.k,
            provided: input.partialsCollected,
          },
        }),
      );
    }

    const decryptedAt = new Date(input.now.getTime());
    this._state = TallySessionState.DECRYPTED;
    this._decryptedAt = decryptedAt;
    if (input.merkleRoot !== undefined) {
      this._merkleRoot = input.merkleRoot;
    }
    this.addDomainEvent(new VotesTalliedEvent(this._electionId, decryptedAt));
    return ok(undefined);
  }

  /**
   * Publishes the results (DECRYPTED → PUBLISHED) and records
   * `counting.results.published`. Rejected (ConflictError) from any state other
   * than DECRYPTED (no skip / no regression); PUBLISHED is terminal.
   */
  markPublished(now: Date): Result<void, AppError> {
    if (!canTransitionTallySessionState(this._state, TallySessionState.PUBLISHED)) {
      return err(this.illegalTransition(TallySessionState.PUBLISHED));
    }
    const publishedAt = new Date(now.getTime());
    this._state = TallySessionState.PUBLISHED;
    this._publishedAt = publishedAt;
    this.addDomainEvent(new ResultsPublishedEvent(this._electionId, publishedAt));
    return ok(undefined);
  }

  /** Builds a ConflictError describing an illegal state transition. */
  private illegalTransition(to: TallySessionState): ConflictError {
    return new ConflictError(`ไม่สามารถเปลี่ยนสถานะการนับจาก ${this._state} เป็น ${to} ได้`, {
      details: { electionId: this._electionId, from: this._state, to },
    });
  }
}
