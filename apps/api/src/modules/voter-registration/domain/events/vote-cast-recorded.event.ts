/**
 * registration.vote.cast-recorded — raised when a vote cast is recorded for a
 * voter in an election (MarkVoteCast). Carries the channel and the state at
 * record time (CONFIRMED in real time, or PENDING_RECONCILIATION on fallback).
 *
 * Extends the foundation {@link DomainEvent} base; the canonical wire format is
 * the {@link DomainEventEnvelope} from `@election/shared-types`.
 *
 * Naming follows the foundation `[domain].[entity].[action]` convention as
 * lower-kebab segments (DOMAIN_EVENT_NAME_PATTERN — the EventBus rejects any
 * other form). The design's `cast_recorded` is expressed here as the valid
 * kebab `cast-recorded`. Pure TypeScript.
 */

import type { DomainEventEnvelope } from "@election/shared-types";

import { DomainEvent } from "../../../../core/domain";
import { VoteCastState } from "../vote-cast-state";
import { VoteChannel } from "../vote-channel";

/** Payload carried by {@link VoteCastRecordedEvent}. */
export interface VoteCastRecordedPayload {
  /** Voter whose cast was recorded. */
  readonly voterId: string;
  /** Election the cast belongs to. */
  readonly electionId: string;
  /** Channel the cast was recorded through. */
  readonly channel: VoteChannel;
  /** State at record time (CONFIRMED or PENDING_RECONCILIATION). */
  readonly state: VoteCastState;
  /** Idempotency token from `crypto.vote.submitted`, when present. */
  readonly voteToken: string | null;
  /** When the cast was recorded (ISO-8601). */
  readonly recordedAt: string;
}

/** Canonical envelope type for the event on the bus / outbox. */
export type VoteCastRecordedEnvelope = DomainEventEnvelope<VoteCastRecordedPayload>;

/** Domain event: a vote cast was recorded. */
export class VoteCastRecordedEvent extends DomainEvent {
  /** Event name in `[domain].[entity].[action]` form (lower-kebab). */
  static readonly NAME = "registration.vote.cast-recorded";

  /** Voter whose cast was recorded. */
  readonly voterId: string;
  /** Election the cast belongs to. */
  readonly electionId: string;
  /** Channel the cast was recorded through. */
  readonly channel: VoteChannel;
  /** State at record time. */
  readonly state: VoteCastState;
  /** Idempotency token, when present. */
  readonly voteToken: string | null;
  /** When the cast was recorded. */
  readonly recordedAt: Date;

  constructor(
    aggregateId: string,
    input: {
      voterId: string;
      electionId: string;
      channel: VoteChannel;
      state: VoteCastState;
      voteToken: string | null;
      recordedAt: Date;
    },
    occurredAt?: Date,
  ) {
    super(VoteCastRecordedEvent.NAME, aggregateId, occurredAt);
    this.voterId = input.voterId;
    this.electionId = input.electionId;
    this.channel = input.channel;
    this.state = input.state;
    this.voteToken = input.voteToken;
    this.recordedAt = input.recordedAt;
  }

  /** The event payload (envelope body). */
  get payload(): VoteCastRecordedPayload {
    return {
      voterId: this.voterId,
      electionId: this.electionId,
      channel: this.channel,
      state: this.state,
      voteToken: this.voteToken,
      recordedAt: this.recordedAt.toISOString(),
    };
  }
}
