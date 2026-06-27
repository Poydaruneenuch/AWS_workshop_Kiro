/**
 * crypto.vote.submitted — raised when an {@link EncryptedVote} is created
 * (a verified encrypted ballot is appended to the immutable log).
 *
 * UNLINKABILITY: the payload carries ONLY the opaque `voteToken` and when it
 * occurred — NO voterId / nationalId / ballotSessionId, NO ciphertext, NO proof.
 * This is exactly the schema foundation integration.md defines for this event
 * (US-012.1 / P-VC1):
 *   { voteToken, occurredAt }
 *
 * Extends the foundation {@link DomainEvent} base; the canonical wire format is
 * the {@link DomainEventEnvelope} from `@election/shared-types`. The name uses
 * lower-kebab segments (DOMAIN_EVENT_NAME_PATTERN — the EventBus rejects any
 * other form). Pure TypeScript — no framework / IO imports.
 */
import type { DomainEventEnvelope } from "@election/shared-types";

import { DomainEvent } from "../../../../core/domain";

/** Payload carried by {@link CryptoVoteSubmittedEvent} — identity-free by design. */
export interface CryptoVoteSubmittedPayload {
  /** Opaque, anonymous vote token (the only locator — carries no identity). */
  readonly voteToken: string;
  /** When the encrypted vote was submitted (ISO-8601). */
  readonly occurredAt: string;
}

/** Canonical envelope type for the event on the bus / outbox. */
export type CryptoVoteSubmittedEnvelope = DomainEventEnvelope<CryptoVoteSubmittedPayload>;

/** Domain event: an encrypted vote was submitted (no identity / content). */
export class CryptoVoteSubmittedEvent extends DomainEvent {
  /** Event name in `[domain].[entity].[action]` form (lower-kebab). */
  static readonly NAME = "crypto.vote.submitted";

  constructor(voteToken: string, occurredAt?: Date) {
    super(CryptoVoteSubmittedEvent.NAME, voteToken, occurredAt);
  }

  /** The opaque vote token (the aggregate id). */
  get voteToken(): string {
    return this.aggregateId;
  }

  /**
   * The event payload (envelope body). Keys are EXACTLY `voteToken` and
   * `occurredAt` — never identity or ballot content (P-VC1).
   */
  get payload(): CryptoVoteSubmittedPayload {
    return {
      voteToken: this.aggregateId,
      occurredAt: this.occurredAt.toISOString(),
    };
  }
}
