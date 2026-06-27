/**
 * admin.election.configured — raised when an Election moves DRAFT → CONFIGURED
 * after its candidates pass validation.
 *
 * Extends the foundation {@link DomainEvent} base; the canonical wire format is
 * the {@link DomainEventEnvelope} from `@election/shared-types`.
 * Naming follows `[domain].[entity].[action]`. Pure TypeScript.
 */

import type { DomainEventEnvelope } from "@election/shared-types";

import { DomainEvent } from "../../../../core/domain";

/** Payload carried by {@link ElectionConfiguredEvent}. */
export interface ElectionConfiguredPayload {
  /** Number of candidates registered at configuration time. */
  readonly candidateCount: number;
  /** Distinct COUNCIL districts that have at least one candidate. */
  readonly councilDistrictCount: number;
}

/** Canonical envelope type for the event on the bus / outbox. */
export type ElectionConfiguredEnvelope = DomainEventEnvelope<ElectionConfiguredPayload>;

/** Domain event: election configured. */
export class ElectionConfiguredEvent extends DomainEvent {
  /** Event name in `[domain].[entity].[action]` form. */
  static readonly NAME = "admin.election.configured";

  /** Number of candidates registered at configuration time. */
  readonly candidateCount: number;
  /** Distinct COUNCIL districts with at least one candidate. */
  readonly councilDistrictCount: number;

  constructor(aggregateId: string, candidateCount: number, councilDistrictCount: number, occurredAt?: Date) {
    super(ElectionConfiguredEvent.NAME, aggregateId, occurredAt);
    this.candidateCount = candidateCount;
    this.councilDistrictCount = councilDistrictCount;
  }

  /** The event payload (envelope body). */
  get payload(): ElectionConfiguredPayload {
    return { candidateCount: this.candidateCount, councilDistrictCount: this.councilDistrictCount };
  }
}
