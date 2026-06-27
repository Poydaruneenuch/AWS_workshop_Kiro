/**
 * voting.ballot.confirmed — raised when a {@link BallotSession} transitions
 * DRAFT → CONFIRMED (the voter confirms and submits their ballot).
 *
 * SECRECY: the payload carries NO ballot content — only the session id, the
 * district (for per-district routing/metrics), and when it occurred. This is
 * exactly the schema foundation integration.md defines for this event:
 *   { ballotSessionId, districtCode, occurredAt }
 *
 * Extends the foundation {@link DomainEvent} base; the canonical wire format is
 * the {@link DomainEventEnvelope} from `@election/shared-types`. The name uses
 * lower-kebab segments (DOMAIN_EVENT_NAME_PATTERN — the EventBus rejects any
 * other form). Pure TypeScript — no framework / IO imports.
 */

import type { DomainEventEnvelope } from "@election/shared-types";

import { DomainEvent } from "../../../../core/domain";

/** Payload carried by {@link BallotConfirmedEvent} — never includes choices. */
export interface BallotConfirmedPayload {
  /** Ballot session that was confirmed. */
  readonly ballotSessionId: string;
  /** District the session belongs to (snapshot). */
  readonly districtCode: string;
  /** When the ballot was confirmed (ISO-8601). */
  readonly occurredAt: string;
}

/** Canonical envelope type for the event on the bus / outbox. */
export type BallotConfirmedEnvelope = DomainEventEnvelope<BallotConfirmedPayload>;

/** Domain event: a ballot was confirmed (no choices in payload — secrecy). */
export class BallotConfirmedEvent extends DomainEvent {
  /** Event name in `[domain].[entity].[action]` form (lower-kebab). */
  static readonly NAME = "voting.ballot.confirmed";

  /** District the session belongs to. */
  readonly districtCode: string;

  constructor(ballotSessionId: string, districtCode: string, occurredAt?: Date) {
    super(BallotConfirmedEvent.NAME, ballotSessionId, occurredAt);
    this.districtCode = districtCode;
  }

  /** Ballot session that was confirmed (the aggregate id). */
  get ballotSessionId(): string {
    return this.aggregateId;
  }

  /** The event payload (envelope body) — carries no ballot content. */
  get payload(): BallotConfirmedPayload {
    return {
      ballotSessionId: this.aggregateId,
      districtCode: this.districtCode,
      occurredAt: this.occurredAt.toISOString(),
    };
  }
}
