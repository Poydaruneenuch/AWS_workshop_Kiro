/**
 * voting.receipt.issued — raised when a {@link VotingReceipt} is issued for a
 * confirmed ballot session.
 *
 * SECRECY: the payload carries the opaque `trackingId` and the session id only
 * — never any candidate id / choice (P-BV3). The tracking id is random and
 * opaque, so it leaks no ballot content and supports later verification
 * (US-009 / US-015).
 *
 * Extends the foundation {@link DomainEvent} base; the canonical wire format is
 * the {@link DomainEventEnvelope} from `@election/shared-types`. The name uses
 * lower-kebab segments (DOMAIN_EVENT_NAME_PATTERN — the EventBus rejects any
 * other form). Pure TypeScript — no framework / IO imports.
 */

import type { DomainEventEnvelope } from "@election/shared-types";

import { DomainEvent } from "../../../../core/domain";

/** Payload carried by {@link ReceiptIssuedEvent} — never includes choices. */
export interface ReceiptIssuedPayload {
  /** Ballot session the receipt belongs to. */
  readonly ballotSessionId: string;
  /** Opaque tracking identifier printed on the receipt. */
  readonly trackingId: string;
  /** When the receipt was issued (ISO-8601). */
  readonly occurredAt: string;
}

/** Canonical envelope type for the event on the bus / outbox. */
export type ReceiptIssuedEnvelope = DomainEventEnvelope<ReceiptIssuedPayload>;

/** Domain event: a voting receipt was issued (opaque tracking id — secrecy). */
export class ReceiptIssuedEvent extends DomainEvent {
  /** Event name in `[domain].[entity].[action]` form (lower-kebab). */
  static readonly NAME = "voting.receipt.issued";

  /** Opaque tracking identifier printed on the receipt. */
  readonly trackingId: string;

  constructor(ballotSessionId: string, trackingId: string, occurredAt?: Date) {
    super(ReceiptIssuedEvent.NAME, ballotSessionId, occurredAt);
    this.trackingId = trackingId;
  }

  /** Ballot session the receipt belongs to (the aggregate id). */
  get ballotSessionId(): string {
    return this.aggregateId;
  }

  /** The event payload (envelope body) — carries no ballot content. */
  get payload(): ReceiptIssuedPayload {
    return {
      ballotSessionId: this.aggregateId,
      trackingId: this.trackingId,
      occurredAt: this.occurredAt.toISOString(),
    };
  }
}
