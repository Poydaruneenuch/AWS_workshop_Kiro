/**
 * voter.account.locked — raised when OTP failures reach the lockout threshold
 * and the AuthSession transitions to LOCKED. Consumed (via the bus / outbox) by
 * the foundation AuditWriter for the append-only audit trail.
 *
 * Extends the foundation {@link DomainEvent} base; the canonical wire format is
 * the {@link DomainEventEnvelope} from `@election/shared-types`.
 * Naming follows `[domain].[entity].[action]`. Pure TypeScript.
 */

import type { DomainEventEnvelope } from "@election/shared-types";

import { DomainEvent } from "../../../../core/domain";

/** Payload carried by {@link VoterAccountLockedEvent}. */
export interface VoterAccountLockedPayload {
  /** OIDC subject identifier of the locked voter. */
  readonly subject: string;
  /** ISO-8601 instant the lock expires. */
  readonly lockedUntil: string;
  /** Number of accumulated failed attempts that triggered the lock. */
  readonly attemptCount: number;
}

/** Canonical envelope type for the event on the bus / outbox. */
export type VoterAccountLockedEnvelope = DomainEventEnvelope<VoterAccountLockedPayload>;

/** Domain event: voter account locked due to repeated OTP failures. */
export class VoterAccountLockedEvent extends DomainEvent {
  /** Event name in `[domain].[entity].[action]` form. */
  static readonly NAME = "voter.account.locked";

  /** OIDC subject identifier of the locked voter. */
  readonly subject: string;
  /** Instant the lock expires. */
  readonly lockedUntil: Date;
  /** Number of accumulated failed attempts that triggered the lock. */
  readonly attemptCount: number;

  constructor(aggregateId: string, subject: string, lockedUntil: Date, attemptCount: number, occurredAt?: Date) {
    super(VoterAccountLockedEvent.NAME, aggregateId, occurredAt);
    this.subject = subject;
    this.lockedUntil = new Date(lockedUntil.getTime());
    this.attemptCount = attemptCount;
  }

  /** The event payload (envelope body). */
  get payload(): VoterAccountLockedPayload {
    return {
      subject: this.subject,
      lockedUntil: this.lockedUntil.toISOString(),
      attemptCount: this.attemptCount,
    };
  }
}
