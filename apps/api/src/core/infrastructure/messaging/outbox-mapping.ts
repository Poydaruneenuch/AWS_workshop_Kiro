/**
 * Outbox row ⇆ envelope mapping (core/infrastructure/messaging).
 *
 * The `OutboxEvent` table stores the *whole* {@link DomainEventEnvelope} in its
 * `payload` JSON column, and uses the envelope's `eventId` as the row `id`. That
 * keeps the idempotency key (eventId == row id) authoritative and lets the
 * dispatcher reconstruct the exact envelope to publish, while `createdAt` /
 * `publishedAt` are managed by the table.
 *
 * Pure TypeScript — only `@election/shared-types` types.
 */
import type { DomainEventEnvelope } from "@election/shared-types";

import type { OutboxRecord } from "./outbox-dispatch";

/** The columns written into the `OutboxEvent` row. */
export interface OutboxRowData {
  /** Row id == `envelope.eventId` (idempotency key). */
  readonly id: string;
  /** Denormalized event name for indexing / observability. */
  readonly eventName: string;
  /** The full serialized envelope (JSON column). */
  readonly payload: DomainEventEnvelope;
}

/** Maps an envelope to the row columns persisted by the {@link OutboxWriter}. */
export function envelopeToRow(
  envelope: DomainEventEnvelope,
): OutboxRowData {
  return {
    id: envelope.eventId,
    eventName: envelope.eventName,
    payload: envelope,
  };
}

/**
 * Reconstructs the {@link DomainEventEnvelope} stored in an {@link OutboxRecord}.
 * The row id is treated as the authoritative `eventId`.
 */
export function recordToEnvelope(record: OutboxRecord): DomainEventEnvelope {
  const stored = record.payload as Partial<DomainEventEnvelope> | undefined;
  const base: DomainEventEnvelope =
    stored && typeof stored === "object"
      ? (stored as DomainEventEnvelope)
      : ({
          eventId: record.id,
          eventName: record.eventName,
          version: 1,
          aggregateId: record.id,
          occurredAt: record.createdAt.toISOString(),
          payload: record.payload,
        } as DomainEventEnvelope);

  // Row id / name are authoritative over whatever was serialized.
  return {
    ...base,
    eventId: record.id,
    eventName: record.eventName,
  };
}
