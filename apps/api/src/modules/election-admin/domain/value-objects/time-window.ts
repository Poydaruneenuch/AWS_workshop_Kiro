/**
 * TimeWindow — value object for a poll's [openAt, closeAt] interval.
 *
 * Invariant: `openAt < closeAt`. Immutable; `withCloseAt` returns a new instance
 * (used by emergency extend). Membership (`contains`) is inclusive of both
 * boundaries — the boundary semantics that property P-EA1 pins down.
 *
 * Deterministic: callers pass a `now` value rather than the VO reading system
 * time. Pure TypeScript — no framework / IO imports.
 */

import { ValueObject } from "../../../../core/domain";
import { Result, ok, err } from "../../../../core/domain";
import { ValidationError, AppError } from "../../../../core/domain";

type TimeWindowProps = {
  readonly openAt: Date;
  readonly closeAt: Date;
};

/** Immutable poll time window with an `openAt < closeAt` invariant. */
export class TimeWindow extends ValueObject<TimeWindowProps> {
  private constructor(props: TimeWindowProps) {
    super(props);
  }

  /** Instant the window opens. */
  get openAt(): Date {
    return new Date(this.props.openAt.getTime());
  }

  /** Instant the window closes. */
  get closeAt(): Date {
    return new Date(this.props.closeAt.getTime());
  }

  /**
   * Builds a {@link TimeWindow}, validating both bounds are valid dates and
   * `openAt < closeAt`. Returns a {@link Result} rather than throwing.
   */
  static create(openAt: Date, closeAt: Date): Result<TimeWindow, AppError> {
    if (!TimeWindow.isValidDate(openAt) || !TimeWindow.isValidDate(closeAt)) {
      return err(new ValidationError("TimeWindow requires valid openAt and closeAt dates"));
    }
    if (openAt.getTime() >= closeAt.getTime()) {
      return err(new ValidationError("TimeWindow requires openAt < closeAt"));
    }
    return ok(new TimeWindow({ openAt: new Date(openAt.getTime()), closeAt: new Date(closeAt.getTime()) }));
  }

  /**
   * Returns a new {@link TimeWindow} with the close instant moved to
   * `newCloseAt`, keeping `openAt`. Validates the invariant still holds.
   */
  withCloseAt(newCloseAt: Date): Result<TimeWindow, AppError> {
    return TimeWindow.create(this.openAt, newCloseAt);
  }

  /** Whether `now` lies within [openAt, closeAt] (both boundaries inclusive). */
  contains(now: Date): boolean {
    const t = now.getTime();
    return t >= this.props.openAt.getTime() && t <= this.props.closeAt.getTime();
  }

  private static isValidDate(value: Date): boolean {
    return value instanceof Date && !Number.isNaN(value.getTime());
  }
}
