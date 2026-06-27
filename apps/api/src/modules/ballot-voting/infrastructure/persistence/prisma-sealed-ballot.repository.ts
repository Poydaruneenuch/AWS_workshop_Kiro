/**
 * PrismaSealedBallotRepository — infrastructure adapter implementing the
 * application {@link SealedBallotRepository} port on top of Prisma
 * (components.md — Infrastructure).
 *
 * Transient staging only — NOT durable vote storage (D3-5). On confirm the
 * selections are sealed here (`unique(ballotSessionId)`, data-model.md) and
 * handed to vote-crypto (a Noop stub for now); once vote-crypto encrypts them it
 * deletes the row. The routing context + choices live in the `payload` JSON
 * column; row ↔ domain translation is delegated to `ballot-voting.mapper.ts`.
 */
import { Injectable } from "@nestjs/common";

import { PrismaService } from "../../../../core/infrastructure/persistence";
import type { SealedBallot, SealedBallotRepository } from "../../application/ports";

import { toDomainSealedBallot, toSealedBallotCreateInput } from "./ballot-voting.mapper";

@Injectable()
export class PrismaSealedBallotRepository implements SealedBallotRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Stages a sealed ballot, overwriting any existing seal for the session
   * (upsert on the unique `ballotSessionId`) so a retried confirm is idempotent.
   */
  async save(sealed: SealedBallot): Promise<void> {
    const data = toSealedBallotCreateInput(sealed);
    await this.prisma.sealedBallot.upsert({
      where: { ballotSessionId: sealed.ballotSessionId },
      create: data,
      update: { payload: data.payload, createdAt: data.createdAt },
    });
  }

  /**
   * Returns the staged seal for `ballotSessionId`, or `null` when none exists
   * (not yet sealed, or already consumed by vote-crypto). Backed by the
   * `unique(ballotSessionId)` index.
   */
  async findByBallotSession(ballotSessionId: string): Promise<SealedBallot | null> {
    const row = await this.prisma.sealedBallot.findUnique({ where: { ballotSessionId } });
    return row ? toDomainSealedBallot(row) : null;
  }

  /**
   * Deletes the staged seal for `ballotSessionId`. Idempotent — deleting a seal
   * that does not exist is a no-op (vote-crypto may have already consumed it).
   */
  async delete(ballotSessionId: string): Promise<void> {
    await this.prisma.sealedBallot.deleteMany({ where: { ballotSessionId } });
  }
}
