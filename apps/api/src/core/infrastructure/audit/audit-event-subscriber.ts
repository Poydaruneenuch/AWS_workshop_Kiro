/**
 * AuditEventSubscriber — routes significant domain events into the audit log
 * (core/infrastructure/audit, task 8.3).
 *
 * Subscribes to the {@link EventBus} for the configured event-name patterns
 * (default: the key cross-unit events from integration.md, plus
 * `crypto.vote.submitted`) and records an {@link AuditRecord} for each through
 * the {@link AuditWriter}. Set the patterns to `["**"]` to audit every event.
 *
 * Idempotency: the outbox dispatches **at-least-once**, so the handler is wrapped
 * with {@link makeIdempotentHandler} to dedupe by `eventId` (per-process) and
 * avoid appending duplicate chain entries on redelivery.
 *
 * Unlinkability: only non-sensitive fields are recorded — the event id / name /
 * version / aggregate reference and correlation id. The event **payload is not
 * copied**, so identity or ballot content never leaks into the audit log
 * (data-model.md AuditEntry rules).
 *
 * Framework/IO is allowed here. Lifecycle is bound to NestJS module hooks:
 * subscriptions are created on init and torn down on destroy.
 */
import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import {
  ActorType,
  type AuditRecordInput,
  type AuditWriter,
  type DomainEventEnvelope,
  type EventBus,
  type Subscription,
} from "@election/shared-types";

import { EVENT_BUS } from "../messaging/messaging.tokens";
import { makeIdempotentHandler } from "../messaging/idempotent-event-handler";
import { AUDITED_EVENT_PATTERNS, AUDIT_WRITER } from "./audit.tokens";

/**
 * Default audited event patterns: the significant cross-unit domain events
 * (integration.md — Domain Events). Override via {@link AUDITED_EVENT_PATTERNS}
 * (e.g. `["**"]` to audit everything).
 */
export const DEFAULT_AUDITED_EVENT_PATTERNS: ReadonlyArray<string> = [
  "crypto.vote.submitted",
  "voting.ballot.confirmed",
  "admin.poll.closed",
  "counting.results.published",
];

@Injectable()
export class AuditEventSubscriber implements OnModuleInit, OnModuleDestroy {
  private readonly subscriptions: Subscription[] = [];

  /** Per-process dedupe so at-least-once redelivery doesn't double-record. */
  private readonly handler = makeIdempotentHandler((event) =>
    this.recordEvent(event as DomainEventEnvelope),
  );

  constructor(
    @Inject(EVENT_BUS) private readonly eventBus: EventBus,
    @Inject(AUDIT_WRITER) private readonly auditWriter: AuditWriter,
    @Inject(AUDITED_EVENT_PATTERNS)
    private readonly patterns: ReadonlyArray<string>,
  ) {}

  /** Subscribes the auditing handler to each configured event pattern. */
  onModuleInit(): void {
    for (const pattern of this.patterns) {
      this.subscriptions.push(this.eventBus.subscribe(pattern, this.handler));
    }
  }

  /** Cancels all subscriptions on shutdown. */
  onModuleDestroy(): void {
    while (this.subscriptions.length > 0) {
      this.subscriptions.pop()?.unsubscribe();
    }
  }

  /** Maps a domain event envelope to a non-sensitive audit record. */
  private async recordEvent(event: DomainEventEnvelope): Promise<void> {
    await this.auditWriter.record(this.toAuditInput(event));
  }

  /**
   * Builds an {@link AuditRecordInput} from an event, copying only
   * non-sensitive routing/trace fields (never the payload).
   */
  private toAuditInput(event: DomainEventEnvelope): AuditRecordInput {
    const metadata: Record<string, unknown> = {
      eventId: event.eventId,
      eventName: event.eventName,
      version: event.version,
    };
    if (event.aggregateType !== undefined) {
      metadata.aggregateType = event.aggregateType;
    }
    if (event.metadata?.correlationId !== undefined) {
      metadata.correlationId = event.metadata.correlationId;
    }

    return {
      actorType: event.metadata?.actorType ?? ActorType.SYSTEM,
      // The event name doubles as a stable, descriptive audit action.
      action: event.eventName,
      // Aggregate reference only — never ballot content / voter identity.
      entityRef: event.aggregateId,
      metadata,
    };
  }
}
