/**
 * OutboxWriter — transactional outbox row writer
 * (core/infrastructure/messaging, task 7.3).
 *
 * Writes an `OutboxEvent` row **inside the same transaction** as the business
 * write so the event and the state change commit atomically (the transactional
 * outbox pattern). Callers pass the {@link TransactionContext} they are already
 * running their business write in (from `UnitOfWork.run`), guaranteeing the row
 * is rolled back with the business change on failure — no lost or phantom events.
 *
 * The row is left unpublished (`publishedAt = NULL`); the background
 * {@link OutboxDispatcher} later publishes it through the {@link EventBus} and
 * marks it published (at-least-once).
 *
 * Framework/IO is allowed here. Unwraps the opaque context to the Prisma
 * transaction client via the persistence adapter's `fromTransactionContext`.
 */
import { Injectable } from "@nestjs/common";
import type {
  DomainEventEnvelope,
  TransactionContext,
} from "@election/shared-types";

import { fromTransactionContext } from "../persistence/prisma-unit-of-work";
import { envelopeToRow } from "./outbox-mapping";

@Injectable()
export class OutboxWriter {
  /**
   * Persists a single domain event to the outbox within `ctx`'s transaction.
   * Must be called from inside `UnitOfWork.run(...)` alongside the business write.
   */
  async write(
    ctx: TransactionContext,
    event: DomainEventEnvelope,
  ): Promise<void> {
    const tx = fromTransactionContext(ctx);
    const row = envelopeToRow(event);
    await tx.outboxEvent.create({
      data: {
        id: row.id,
        eventName: row.eventName,
        // Prisma JSON column — store the full envelope.
        payload: row.payload as unknown as object,
      },
    });
  }

  /**
   * Persists many events in order within `ctx`'s transaction. Preserves input
   * order so per-aggregate causal ordering is reflected by `createdAt`.
   */
  async writeAll(
    ctx: TransactionContext,
    events: ReadonlyArray<DomainEventEnvelope>,
  ): Promise<void> {
    for (const event of events) {
      await this.write(ctx, event);
    }
  }
}
