/**
 * counting.results.published — raised when a {@link TallySession} transitions
 * DECRYPTED → PUBLISHED (the results + universal-verifiability transcript are
 * released for public reading and downstream dashboards).
 *
 * The payload carries ONLY the election id and when it was published — NO
 * per-candidate totals, NO ballot content, NO voter identity. This matches the
 * schema foundation integration.md defines for this event:
 *   { electionId, publishedAt }
 *
 * Extends the foundation {@link DomainEvent} base; the canonical wire format is
 * the {@link DomainEventEnvelope} from `@election/shared-types`. The name uses
 * lower-kebab segments (DOMAIN_EVENT_NAME_PATTERN — the EventBus rejects any
 * other form). Pure TypeScript — no framework / IO imports.
 */
import type { DomainEventEnvelope } from "@election/shared-types";

import { DomainEvent } from "../../../../core/domain";

/** Payload carried by {@link ResultsPublishedEvent} — identity-free by design. */
export interface ResultsPublishedPayload {
  /** Election whose results were published. */
  readonly electionId: string;
  /** When the results were published (ISO-8601). */
  readonly publishedAt: string;
}

/** Canonical envelope type for the event on the bus / outbox. */
export type ResultsPublishedEnvelope = DomainEventEnvelope<ResultsPublishedPayload>;

/** Domain event: an election's results were published. */
export class ResultsPublishedEvent extends DomainEvent {
  /** Event name in `[domain].[entity].[action]` form (lower-kebab). */
  static readonly NAME = "counting.results.published";

  constructor(electionId: string, publishedAt?: Date) {
    super(ResultsPublishedEvent.NAME, electionId, publishedAt);
  }

  /** Election whose results were published (the aggregate id). */
  get electionId(): string {
    return this.aggregateId;
  }

  /** The event payload (envelope body) — carries no totals or content. */
  get payload(): ResultsPublishedPayload {
    return {
      electionId: this.aggregateId,
      publishedAt: this.occurredAt.toISOString(),
    };
  }
}
