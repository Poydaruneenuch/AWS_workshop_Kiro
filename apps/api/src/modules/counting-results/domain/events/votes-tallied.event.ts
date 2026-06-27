/**
 * counting.votes.tallied — raised when a {@link TallySession} transitions
 * COLLECTING_SHARES → DECRYPTED (the homomorphic totals have been threshold-
 * decrypted into a {@link TallyResult}).
 *
 * The payload carries ONLY the election id and when the tally occurred — NO
 * per-candidate totals, NO ballot content, NO voter identity. This matches the
 * schema foundation integration.md defines for this event:
 *   { electionId, talliedAt }
 *
 * Extends the foundation {@link DomainEvent} base; the canonical wire format is
 * the {@link DomainEventEnvelope} from `@election/shared-types`. The name uses
 * lower-kebab segments (DOMAIN_EVENT_NAME_PATTERN — the EventBus rejects any
 * other form). Pure TypeScript — no framework / IO imports.
 */
import type { DomainEventEnvelope } from "@election/shared-types";

import { DomainEvent } from "../../../../core/domain";

/** Payload carried by {@link VotesTalliedEvent} — identity-free by design. */
export interface VotesTalliedPayload {
  /** Election whose votes were tallied. */
  readonly electionId: string;
  /** When the tally (threshold decryption) completed (ISO-8601). */
  readonly talliedAt: string;
}

/** Canonical envelope type for the event on the bus / outbox. */
export type VotesTalliedEnvelope = DomainEventEnvelope<VotesTalliedPayload>;

/** Domain event: an election's homomorphic totals were threshold-decrypted. */
export class VotesTalliedEvent extends DomainEvent {
  /** Event name in `[domain].[entity].[action]` form (lower-kebab). */
  static readonly NAME = "counting.votes.tallied";

  constructor(electionId: string, talliedAt?: Date) {
    super(VotesTalliedEvent.NAME, electionId, talliedAt);
  }

  /** Election whose votes were tallied (the aggregate id). */
  get electionId(): string {
    return this.aggregateId;
  }

  /** The event payload (envelope body) — carries no totals or content. */
  get payload(): VotesTalliedPayload {
    return {
      electionId: this.aggregateId,
      talliedAt: this.occurredAt.toISOString(),
    };
  }
}
