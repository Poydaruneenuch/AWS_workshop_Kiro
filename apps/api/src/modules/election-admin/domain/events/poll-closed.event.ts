/**
 * admin.poll.closed — raised when a PollSchedule transitions to CLOSED.
 *
 * Extends the foundation {@link DomainEvent} base; the canonical wire format is
 * the {@link DomainEventEnvelope} from `@election/shared-types`.
 * Naming follows `[domain].[entity].[action]`. Pure TypeScript.
 */

import type { DomainEventEnvelope } from "@election/shared-types";

import { DomainEvent } from "../../../../core/domain";

/** Payload carried by {@link PollClosedEvent}. */
export interface PollClosedPayload {
  /** Election the schedule belongs to. */
  readonly electionId: string;
  /** Effective close instant (ISO-8601). */
  readonly closeAt: string;
}

/** Canonical envelope type for the event on the bus / outbox. */
export type PollClosedEnvelope = DomainEventEnvelope<PollClosedPayload>;

/** Domain event: poll closed. */
export class PollClosedEvent extends DomainEvent {
  /** Event name in `[domain].[entity].[action]` form. */
  static readonly NAME = "admin.poll.closed";

  /** Election the schedule belongs to. */
  readonly electionId: string;
  /** Effective close instant. */
  readonly closeAt: Date;

  constructor(aggregateId: string, electionId: string, closeAt: Date, occurredAt?: Date) {
    super(PollClosedEvent.NAME, aggregateId, occurredAt);
    this.electionId = electionId;
    this.closeAt = closeAt;
  }

  /** The event payload (envelope body). */
  get payload(): PollClosedPayload {
    return { electionId: this.electionId, closeAt: this.closeAt.toISOString() };
  }
}
