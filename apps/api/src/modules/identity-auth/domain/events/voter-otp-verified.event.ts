/**
 * voter.otp.verified — raised when a voter successfully verifies the OTP,
 * moving the AuthSession to AUTHENTICATED (a session JWT is then issued).
 *
 * Extends the foundation {@link DomainEvent} base; the canonical wire format is
 * the {@link DomainEventEnvelope} from `@election/shared-types`.
 * Naming follows `[domain].[entity].[action]`. Pure TypeScript.
 */

import type { DomainEventEnvelope } from "@election/shared-types";

import { DomainEvent } from "../../../../core/domain";

/** Payload carried by {@link VoterOtpVerifiedEvent}. */
export interface VoterOtpVerifiedPayload {
  /** OIDC subject identifier of the authenticated voter. */
  readonly subject: string;
}

/** Canonical envelope type for the event on the bus / outbox. */
export type VoterOtpVerifiedEnvelope = DomainEventEnvelope<VoterOtpVerifiedPayload>;

/** Domain event: voter OTP verified (authentication complete). */
export class VoterOtpVerifiedEvent extends DomainEvent {
  /** Event name in `[domain].[entity].[action]` form. */
  static readonly NAME = "voter.otp.verified";

  /** OIDC subject identifier of the authenticated voter. */
  readonly subject: string;

  constructor(aggregateId: string, subject: string, occurredAt?: Date) {
    super(VoterOtpVerifiedEvent.NAME, aggregateId, occurredAt);
    this.subject = subject;
  }

  /** The event payload (envelope body). */
  get payload(): VoterOtpVerifiedPayload {
    return { subject: this.subject };
  }
}
