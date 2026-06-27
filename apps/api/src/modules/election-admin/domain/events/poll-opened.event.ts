/**
 * admin.poll.opened — raised when a PollSchedule transitions SCHEDULED → OPEN.
 *
 * Extends the foundation {@link DomainEvent} base; the canonical wire format is
 * the {@link DomainEventEnvelope} from `@election/shared-types`.
 * Naming follows `[domain].[entity].[action]`. Pure TypeScript.
 */

import type { DomainEventEnvelope } from "@election/shared-types";

import { DomainEvent } from "../../../../core/domain";

/** Payload carried by {@link PollOpenedEvent}. */
export interface PollOpenedPayload {
  /** Election the schedule belongs to. */
  readonly electionId: string;
  /** Window open instant (ISO-8601). */
  readonly openAt: string;
  /** Window close instant (ISO-8601). */
  readonly closeAt: string;
}

/** Canonical envelope type for the event on the bus / outbox. */
export type PollOpenedEnvelope = DomainEventEnvelope<PollOpenedPayload>;

/** Domain event: poll opened. */
export class PollOpenedEvent extends DomainEvent {
  /** Event name in `[domain].[entity].[action]` form. */
  static readonly NAME = "admin.poll.opened";

  /** Election the schedule belongs to. */
  readonly electionId: string;
  /** Window open instant. */
  readonly openAt: Date;
  /** Window close instant. */
  readonly closeAt: Date;

  constructor(aggregateId: string, electionId: string, openAt: Date, closeAt: Date, occurredAt?: Date) {
    super(PollOpenedEvent.NAME, aggregateId, occurredAt);
    this.electionId = electionId;
    this.openAt = openAt;
    this.closeAt = closeAt;
  }

  /** The event payload (envelope body). */
  get payload(): PollOpenedPayload {
    return {
      electionId: this.electionId,
      openAt: this.openAt.toISOString(),
      closeAt: this.closeAt.toISOString(),
    };
  }
}
