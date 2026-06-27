/**
 * PollSchedule — aggregate root for an election's open/close schedule.
 *
 * State machine (poll-schedule-state.ts):
 *
 *   SCHEDULED → OPEN ⇄ PAUSED → CLOSED
 *
 * Transitions (`open`, `close`, `pause`, `resume`, `extend`) are total and
 * return {@link Result}; invalid transitions yield an
 * {@link InvalidPollTransitionError} instead of throwing.
 *
 * `extend` moves the close instant strictly forward only (monotonic — property
 * P-EA2); a non-forward target, or extending a CLOSED poll, returns a
 * {@link ScheduleExtensionError}. Successful transitions record domain events
 * (`admin.poll.opened|closed|paused|extended`) pulled by the infrastructure
 * layer (transactional outbox).
 *
 * Voting is only ever permitted while OPEN within the window — that decision
 * lives in the pure {@link PollWindowPolicy} (property P-EA1), keeping this
 * aggregate free of "now" reads.
 *
 * Pure TypeScript — no framework / IO imports.
 */

import { AggregateRoot } from "../../../core/domain";
import { Result, ok, err } from "../../../core/domain";
import { AppError } from "../../../core/domain";

import { InvalidPollTransitionError, ScheduleExtensionError } from "./errors";
import { PollClosedEvent, PollExtendedEvent, PollOpenedEvent, PollPausedEvent } from "./events";
import { PollScheduleState } from "./poll-schedule-state";
import { TimeWindow } from "./value-objects/time-window";

/**
 * A plain, framework-free snapshot of a schedule's persistent fields. Used by
 * {@link PollSchedule.from} for rehydration and by property tests.
 */
export interface PollScheduleSnapshot {
  /** Schedule id (defaults to a placeholder when omitted in tests). */
  readonly id?: string;
  /** Owning election id (defaults to a placeholder when omitted in tests). */
  readonly electionId?: string;
  /** Window open instant. */
  readonly openAt: Date;
  /** Window close instant. */
  readonly closeAt: Date;
  /** Current state. */
  readonly state: PollScheduleState;
  /** When the poll was paused, if currently/last PAUSED. */
  readonly pausedAt?: Date | null;
}

/** Aggregate root tracking an election's poll open/close lifecycle. */
export class PollSchedule extends AggregateRoot<string> {
  private readonly _electionId: string;
  private _window: TimeWindow;
  private _state: PollScheduleState;
  private _pausedAt: Date | null;

  private constructor(
    id: string,
    electionId: string,
    window: TimeWindow,
    state: PollScheduleState,
    pausedAt: Date | null,
  ) {
    super(id);
    this._electionId = electionId;
    this._window = window;
    this._state = state;
    this._pausedAt = pausedAt;
  }

  /**
   * Creates a new schedule in {@link PollScheduleState.SCHEDULED} from a valid
   * {@link TimeWindow}. Returns a {@link Result} (the window enforces
   * `openAt < closeAt`).
   */
  static schedule(id: string, electionId: string, openAt: Date, closeAt: Date): Result<PollSchedule, AppError> {
    if (typeof id !== "string" || id.trim().length === 0) {
      return err(new InvalidPollTransitionError("PollSchedule id must be a non-empty string"));
    }
    if (typeof electionId !== "string" || electionId.trim().length === 0) {
      return err(new InvalidPollTransitionError("PollSchedule electionId must be a non-empty string"));
    }
    return TimeWindow.create(openAt, closeAt).map(
      (window) => new PollSchedule(id.trim(), electionId.trim(), window, PollScheduleState.SCHEDULED, null),
    );
  }

  /**
   * Rehydrates a schedule from a {@link PollScheduleSnapshot}. Throws only if the
   * snapshot violates the `openAt < closeAt` window invariant (a programming
   * error in reconstruction, not a domain transition).
   */
  static from(snapshot: PollScheduleSnapshot): PollSchedule {
    const window = TimeWindow.create(snapshot.openAt, snapshot.closeAt);
    if (window.isErr()) {
      throw new Error(`Invalid PollSchedule snapshot: ${window.unwrapErr().message}`);
    }
    return new PollSchedule(
      snapshot.id ?? "poll-schedule",
      snapshot.electionId ?? "election",
      window.unwrap(),
      snapshot.state,
      snapshot.pausedAt ?? null,
    );
  }

  /** Owning election id. */
  get electionId(): string {
    return this._electionId;
  }

  /** Current state. */
  get state(): PollScheduleState {
    return this._state;
  }

  /** Window open instant. */
  get openAt(): Date {
    return this._window.openAt;
  }

  /** Window close instant. */
  get closeAt(): Date {
    return this._window.closeAt;
  }

  /** The full time window value object. */
  get window(): TimeWindow {
    return this._window;
  }

  /** When the poll was paused, or null. */
  get pausedAt(): Date | null {
    return this._pausedAt === null ? null : new Date(this._pausedAt.getTime());
  }

  /** SCHEDULED → OPEN. Records `admin.poll.opened`. */
  open(now?: Date): Result<void, AppError> {
    if (this._state !== PollScheduleState.SCHEDULED) {
      return err(this.invalidTransition("open", PollScheduleState.OPEN));
    }
    this._state = PollScheduleState.OPEN;
    this.addDomainEvent(new PollOpenedEvent(this.id, this._electionId, this.openAt, this.closeAt, now));
    return ok(undefined);
  }

  /** OPEN | PAUSED → CLOSED (terminal). Records `admin.poll.closed`. */
  close(now?: Date): Result<void, AppError> {
    if (this._state !== PollScheduleState.OPEN && this._state !== PollScheduleState.PAUSED) {
      return err(this.invalidTransition("close", PollScheduleState.CLOSED));
    }
    this._state = PollScheduleState.CLOSED;
    this.addDomainEvent(new PollClosedEvent(this.id, this._electionId, this.closeAt, now));
    return ok(undefined);
  }

  /** OPEN → PAUSED. Records `admin.poll.paused`. */
  pause(now: Date = new Date()): Result<void, AppError> {
    if (this._state !== PollScheduleState.OPEN) {
      return err(this.invalidTransition("pause", PollScheduleState.PAUSED));
    }
    this._state = PollScheduleState.PAUSED;
    this._pausedAt = new Date(now.getTime());
    this.addDomainEvent(new PollPausedEvent(this.id, this._electionId, this._pausedAt, now));
    return ok(undefined);
  }

  /** PAUSED → OPEN. Clears the paused marker. */
  resume(): Result<void, AppError> {
    if (this._state !== PollScheduleState.PAUSED) {
      return err(this.invalidTransition("resume", PollScheduleState.OPEN));
    }
    this._state = PollScheduleState.OPEN;
    this._pausedAt = null;
    return ok(undefined);
  }

  /**
   * Moves the close instant strictly forward (monotonic — property P-EA2).
   *
   * Succeeds iff the poll is not CLOSED and `newCloseAt` is strictly later than
   * the current close instant; otherwise returns a {@link ScheduleExtensionError}
   * (time can never shrink). Records `admin.poll.extended` and returns the
   * schedule for chaining.
   */
  extend(newCloseAt: Date, now?: Date): Result<PollSchedule, AppError> {
    if (this._state === PollScheduleState.CLOSED) {
      return err(new ScheduleExtensionError("ขยายเวลาไม่ได้: หีบปิดแล้ว", { details: { state: this._state } }));
    }
    const previousCloseAt = this.closeAt;
    if (!(newCloseAt instanceof Date) || Number.isNaN(newCloseAt.getTime())) {
      return err(new ScheduleExtensionError("เวลาปิดใหม่ไม่ถูกต้อง"));
    }
    if (newCloseAt.getTime() <= previousCloseAt.getTime()) {
      return err(
        new ScheduleExtensionError(undefined, {
          details: { previousCloseAt: previousCloseAt.toISOString(), newCloseAt: newCloseAt.toISOString() },
        }),
      );
    }

    const moved = this._window.withCloseAt(newCloseAt);
    if (moved.isErr()) {
      return err(moved.unwrapErr());
    }
    this._window = moved.unwrap();
    this.addDomainEvent(new PollExtendedEvent(this.id, this._electionId, previousCloseAt, this.closeAt, now));
    return ok(this);
  }

  private invalidTransition(action: string, target: PollScheduleState): InvalidPollTransitionError {
    return new InvalidPollTransitionError(`ไม่สามารถ ${action} (→ ${target}) จากสถานะ ${this._state}`, {
      details: { action, from: this._state, to: target },
    });
  }
}
