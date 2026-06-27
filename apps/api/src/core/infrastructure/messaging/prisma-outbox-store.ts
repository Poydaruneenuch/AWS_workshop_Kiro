/**
 * PrismaOutboxStore — Postgres-backed {@link OutboxStore}
 * (core/infrastructure/messaging, task 7.3).
 *
 * Reads pending outbox rows and marks them published. Used by the
 * {@link OutboxDispatcher}. Fetches `publishedAt IS NULL` ordered by `createdAt`
 * ascending so events drain FIFO, preserving per-aggregate causal order
 * (integration.md — Ordering).
 *
 * Framework/IO is allowed here. The dispatcher runs *outside* any business
 * transaction, so this adapter uses the shared {@link PrismaService} directly.
 */
import { Injectable } from "@nestjs/common";

import { PrismaService } from "../persistence/prisma.service";
import type { OutboxRecord, OutboxStore } from "./outbox-dispatch";

@Injectable()
export class PrismaOutboxStore implements OutboxStore {
  constructor(private readonly prisma: PrismaService) {}

  async fetchUnpublished(limit: number): Promise<Array<OutboxRecord>> {
    const rows = await this.prisma.outboxEvent.findMany({
      where: { publishedAt: null },
      orderBy: { createdAt: "asc" },
      take: limit,
    });

    return rows.map((row) => ({
      id: row.id,
      eventName: row.eventName,
      payload: row.payload,
      createdAt: row.createdAt,
      publishedAt: row.publishedAt,
    }));
  }

  async markPublished(id: string): Promise<void> {
    // Idempotent: scope the update to still-pending rows so a duplicate
    // mark-published (after a redelivery) is a harmless no-op.
    await this.prisma.outboxEvent.updateMany({
      where: { id, publishedAt: null },
      data: { publishedAt: new Date() },
    });
  }
}
