/**
 * HashChainAuditWriter — Postgres-backed {@link AuditWriter} adapter
 * (core/infrastructure/audit, task 8.2).
 *
 * Appends `AuditEntry` rows **append-only** (UPDATE/DELETE are rejected by the
 * DB trigger from the initial migration) and chains them with a tamper-evident
 * hash: `entryHash = hash(prevHash + canonical(payload))` (see
 * {@link computeEntryHash}). The `prevHash` of each new entry is the previous
 * entry's `entryHash`, anchored at {@link GENESIS_HASH} for the first row.
 *
 * Chaining requires a consistent view of "the previous entry", so writes are
 * **serialised in-process** through a promise queue: a cached tail hash is
 * advanced atomically per write, and concurrent `record(...)` calls are applied
 * one-at-a-time in arrival order. The cache is invalidated (re-read from the DB)
 * after any failure so the chain re-synchronises.
 *
 * Unlinkability: this adapter persists exactly the fields it is given and adds
 * no identity. Callers (e.g. the audit event subscriber) are responsible for
 * passing only non-sensitive `entityRef` / `metadata` (never ballot content or
 * voter identity) — data-model.md AuditEntry rules.
 *
 * Framework/IO is allowed here. The writer runs outside any business
 * transaction (audit follows side-effects), so it uses the shared
 * {@link PrismaService} directly.
 */
import { Inject, Injectable } from "@nestjs/common";
import type {
  AuditRecord,
  AuditRecordInput,
  AuditWriter,
  Clock,
} from "@election/shared-types";

import { PrismaService } from "../persistence/prisma.service";
import { CLOCK } from "./audit.tokens";
import {
  GENESIS_HASH,
  computeEntryHash,
  type AuditChainPayload,
} from "./audit-hash-chain";

@Injectable()
export class HashChainAuditWriter implements AuditWriter {
  /** Cached hash of the last persisted entry; `null` means "unknown, re-read". */
  private tailHash: string | null = null;

  /** Serialises writes so the hash chain advances atomically per entry. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Appends an entry to the audit chain and returns the persisted record.
   * Concurrency-safe within the process: calls are applied sequentially.
   */
  async record(input: AuditRecordInput): Promise<AuditRecord> {
    const run = this.queue.then(
      () => this.append(input),
      () => this.append(input),
    );
    // Keep the queue chained without letting a rejected write poison the queue.
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  /** Critical section: compute the next link and persist it append-only. */
  private async append(input: AuditRecordInput): Promise<AuditRecord> {
    const prevHash = this.tailHash ?? (await this.loadTailHash());
    const occurredAt = this.clock.now();

    const payload: AuditChainPayload = {
      actorType: input.actorType,
      action: input.action,
      entityRef: input.entityRef,
      occurredAt: occurredAt.toISOString(),
      metadata: input.metadata,
    };
    const entryHash = computeEntryHash(prevHash, payload);

    try {
      const row = await this.prisma.auditEntry.create({
        data: {
          occurredAt,
          actorType: input.actorType,
          action: input.action,
          entityRef: input.entityRef ?? null,
          prevHash,
          entryHash,
          // Prisma JSON column; omit when no metadata supplied.
          metadata:
            input.metadata === undefined
              ? undefined
              : (input.metadata as unknown as object),
        },
      });

      this.tailHash = entryHash;

      return {
        id: row.id.toString(),
        occurredAt: payload.occurredAt,
        actorType: input.actorType,
        action: input.action,
        entityRef: input.entityRef,
        metadata: input.metadata,
        prevHash,
        entryHash,
      };
    } catch (error) {
      // Re-sync from the DB on the next write rather than trusting a stale tail.
      this.tailHash = null;
      throw error;
    }
  }

  /** Reads the current tail hash from the DB, or genesis for an empty log. */
  private async loadTailHash(): Promise<string> {
    const last = await this.prisma.auditEntry.findFirst({
      orderBy: { id: "desc" },
      select: { entryHash: true },
    });
    return last?.entryHash ?? GENESIS_HASH;
  }
}
