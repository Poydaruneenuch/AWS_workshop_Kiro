/**
 * voter.identity.verified — raised when a voter's identity is verified via the
 * Digital ID provider (OIDC), moving the AuthSession to IDENTITY_VERIFIED.
 *
 * Extends the foundation {@link DomainEvent} base; the canonical wire format is
 * the {@link DomainEventEnvelope} from `@election/shared-types`.
 * Naming follows `[domain].[entity].[action]`. Pure TypeScript.
 */

import type { DomainEventEnvelope } from "@election/shared-types";

import { DomainEvent } from "../../../../core/domain";

/** Payload carried by {@link VoterIdentityVerifiedEvent}. */
export interface VoterIdentityVerifiedPayload {
  /** OIDC subject identifier of the verified voter. */
  readonly subject: string;
}

/** Canonical envelope type for the event on the bus / outbox. */
export type VoterIdentityVerifiedEnvelope = DomainEventEnvelope<VoterIdentityVerifiedPayload>;

/** Domain event: voter identity verified. */
export class VoterIdentityVerifiedEvent extends DomainEvent {
  /** Event name in `[domain].[entity].[action]` form. */
  static readonly NAME = "voter.identity.verified";

  /** OIDC subject identifier of the verified voter. */
  readonly subject: string;

  constructor(aggregateId: string, subject: string, occurredAt?: Date) {
    super(VoterIdentityVerifiedEvent.NAME, aggregateId, occurredAt);
    this.subject = subject;
  }

  /** The event payload (envelope body). */
  get payload(): VoterIdentityVerifiedPayload {
    return { subject: this.subject };
  }
}
