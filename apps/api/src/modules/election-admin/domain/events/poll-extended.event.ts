/**
 * admin.poll.extended — raised when a PollSchedule's close instant is moved
 * forward via emergency extend (monotonic — property P-EA2).
 *
 * Extends the foundation {@link DomainEvent} base; the canonical wire format is
 * the {@link DomainEventEnvelope} from `@election/shared-types`.
 * Naming follows `[domain].[entity].[action]`. Pure TypeScript.
 */

import type { DomainEventEnvelope } from "@election/shared-types";

import { DomainEvent } from "../../../../core/domain";

/** Payload carried by {@link PollExtendedEvent}. */
export interface PollExtendedPayload {
  /** Election the schedule belongs to. */
  readonly electionId: string;
  /** Previous close instant (ISO-8601). */
  readonly previousCloseAt: string;
  /** New close instant after extension (ISO-8601), strictly later. */
  readonly newCloseAt: string;
}

/** Canonical envelope type for the event on the bus / outbox. */
export type PollExtendedEnvelope = DomainEventEnvelope<PollExtendedPayload>;

/** Domain event: poll extended. */
export class PollExtendedEvent extends DomainEvent {
  /** Event name in `[domain].[entity].[action]` form. */
  static readonly NAME = "admin.poll.extended";

  /** Election the schedule belongs to. */
  readonly electionId: string;
  /** Previous close instant. */
  readonly previousCloseAt: Date;
  /** New close instant after extension. */
  readonly newCloseAt: Date;

  constructor(
    aggregateId: string,
    electionId: string,
    previousCloseAt: Date,
    newCloseAt: Date,
    occurredAt?: Date,
  ) {
    super(PollExtendedEvent.NAME, aggregateId, occurredAt);
    this.electionId = electionId;
    this.previousCloseAt = previousCloseAt;
    this.newCloseAt = newCloseAt;
  }

  /** The event payload (envelope body). */
  get payload(): PollExtendedPayload {
    return {
      electionId: this.electionId,
      previousCloseAt: this.previousCloseAt.toISOString(),
      newCloseAt: this.newCloseAt.toISOString(),
    };
  }
}
