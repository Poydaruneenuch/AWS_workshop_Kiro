/**
 * registration.voter.registered-online — raised when a voter completes online
 * registration for an election (RegisterOnlineVoting), creating an
 * {@link OnlineRegistration} in status REGISTERED.
 *
 * Extends the foundation {@link DomainEvent} base; the canonical wire format is
 * the {@link DomainEventEnvelope} from `@election/shared-types`.
 *
 * Naming follows the foundation `[domain].[entity].[action]` convention as
 * lower-kebab segments (DOMAIN_EVENT_NAME_PATTERN — the EventBus rejects any
 * other form). The design's `registered_online` is expressed here as the valid
 * kebab `registered-online`. Pure TypeScript.
 */

import type { DomainEventEnvelope } from "@election/shared-types";

import { DomainEvent } from "../../../../core/domain";

/** Payload carried by {@link VoterRegisteredOnlineEvent}. */
export interface VoterRegisteredOnlinePayload {
  /** Voter who registered. */
  readonly voterId: string;
  /** Election the registration is for. */
  readonly electionId: string;
  /** District snapshot at registration time (`BKK-NN`). */
  readonly districtCode: string;
  /** Confirmation reference issued to the voter. */
  readonly confirmationRef: string;
  /** When the registration was recorded (ISO-8601). */
  readonly registeredAt: string;
}

/** Canonical envelope type for the event on the bus / outbox. */
export type VoterRegisteredOnlineEnvelope = DomainEventEnvelope<VoterRegisteredOnlinePayload>;

/** Domain event: a voter registered to vote online. */
export class VoterRegisteredOnlineEvent extends DomainEvent {
  /** Event name in `[domain].[entity].[action]` form (lower-kebab). */
  static readonly NAME = "registration.voter.registered-online";

  /** Voter who registered. */
  readonly voterId: string;
  /** Election the registration is for. */
  readonly electionId: string;
  /** District snapshot at registration time. */
  readonly districtCode: string;
  /** Confirmation reference issued to the voter. */
  readonly confirmationRef: string;
  /** When the registration was recorded. */
  readonly registeredAt: Date;

  constructor(
    aggregateId: string,
    input: {
      voterId: string;
      electionId: string;
      districtCode: string;
      confirmationRef: string;
      registeredAt: Date;
    },
    occurredAt?: Date,
  ) {
    super(VoterRegisteredOnlineEvent.NAME, aggregateId, occurredAt);
    this.voterId = input.voterId;
    this.electionId = input.electionId;
    this.districtCode = input.districtCode;
    this.confirmationRef = input.confirmationRef;
    this.registeredAt = input.registeredAt;
  }

  /** The event payload (envelope body). */
  get payload(): VoterRegisteredOnlinePayload {
    return {
      voterId: this.voterId,
      electionId: this.electionId,
      districtCode: this.districtCode,
      confirmationRef: this.confirmationRef,
      registeredAt: this.registeredAt.toISOString(),
    };
  }
}
