/**
 * admin.poll.paused — raised when a PollSchedule transitions OPEN → PAUSED
 * (emergency control).
 *
 * Extends the foundation {@link DomainEvent} base; the canonical wire format is
 * the {@link DomainEventEnvelope} from `@election/shared-types`.
 * Naming follows `[domain].[entity].[action]`. Pure TypeScript.
 */

import type { DomainEventEnvelope } from "@election/shared-types";

import { DomainEvent } from "../../../../core/domain";

/** Payload carried by {@link PollPausedEvent}. */
export interface PollPausedPayload {
  /** Election the schedule belongs to. */
  readonly electionId: string;
  /** Instant the poll was paused (ISO-8601). */
  readonly pausedAt: string;
}

/** Canonical envelope type for the event on the bus / outbox. */
export type PollPausedEnvelope = DomainEventEnvelope<PollPausedPayload>;

/** Domain event: poll paused. */
export class PollPausedEvent extends DomainEvent {
  /** Event name in `[domain].[entity].[action]` form. */
  static readonly NAME = "admin.poll.paused";

  /** Election the schedule belongs to. */
  readonly electionId: string;
  /** Instant the poll was paused. */
  readonly pausedAt: Date;

  constructor(aggregateId: string, electionId: string, pausedAt: Date, occurredAt?: Date) {
    super(PollPausedEvent.NAME, aggregateId, occurredAt);
    this.electionId = electionId;
    this.pausedAt = pausedAt;
  }

  /** The event payload (envelope body). */
  get payload(): PollPausedPayload {
    return { electionId: this.electionId, pausedAt: this.pausedAt.toISOString() };
  }
}
