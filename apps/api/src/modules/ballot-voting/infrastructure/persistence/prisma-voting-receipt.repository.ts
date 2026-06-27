/**
 * PrismaVotingReceiptRepository — infrastructure adapter implementing the
 * application {@link VotingReceiptRepository} port on top of Prisma
 * (components.md — Infrastructure).
 *
 * Persists / loads the {@link VotingReceipt} entity, a single-row write keyed on
 * the `unique(ballotSessionId)` (1:1 with a session) and `unique(trackingId)`
 * constraints (data-model.md). SECRECY (P-BV3): a persisted receipt holds only
 * the opaque tracking id and the confirmation instant — never any ballot
 * content. Row ↔ domain translation is delegated to `ballot-voting.mapper.ts`.
 */
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { PrismaService } from "../../../../core/infrastructure/persistence";
import type {
  VotingReceiptInsertResult,
  VotingReceiptRepository,
} from "../../application/ports";
import type { VotingReceipt } from "../../domain";

import { toDomainVotingReceipt, toVotingReceiptCreateInput } from "./ballot-voting.mapper";

/** Prisma error code raised on a unique-constraint violation. */
const UNIQUE_VIOLATION = "P2002";

@Injectable()
export class PrismaVotingReceiptRepository implements VotingReceiptRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Persists a newly issued receipt. A duplicate `ballotSessionId` / `trackingId`
   * violates the DB unique constraint (P2002) — surfaced to the caller; the
   * confirm flow issues exactly one receipt per session (idempotent confirm,
   * P-BV2).
   */
  async save(receipt: VotingReceipt): Promise<void> {
    await this.prisma.votingReceipt.create({ data: toVotingReceiptCreateInput(receipt) });
  }

  /**
   * Idempotent insert-or-ignore keyed by `unique(ballotSessionId)`. Inserts
   * `receipt` when absent (`inserted: true`); on a unique violation it leaves
   * the existing row untouched and returns it (`inserted: false`). Never raises
   * a duplicate-key error to the caller — it is the concurrency gate that keeps
   * confirm idempotent when two racing requests both load the same DRAFT (P-BV2).
   */
  async insertIfAbsent(receipt: VotingReceipt): Promise<VotingReceiptInsertResult> {
    try {
      await this.prisma.votingReceipt.create({ data: toVotingReceiptCreateInput(receipt) });
      return { inserted: true, current: receipt };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === UNIQUE_VIOLATION) {
        // A receipt already exists for this session — a racing writer won.
        // Honour the persisted authoritative row.
        const existing = await this.findByBallotSession(receipt.ballotSessionId);
        if (existing !== null) {
          return { inserted: false, current: existing };
        }
      }
      throw error;
    }
  }

  /**
   * Loads the receipt for `ballotSessionId`, or `null` when the session has not
   * been confirmed / no receipt was issued. Backed by the
   * `unique(ballotSessionId)` index.
   */
  async findByBallotSession(ballotSessionId: string): Promise<VotingReceipt | null> {
    const row = await this.prisma.votingReceipt.findUnique({ where: { ballotSessionId } });
    return row ? toDomainVotingReceipt(row) : null;
  }
}
