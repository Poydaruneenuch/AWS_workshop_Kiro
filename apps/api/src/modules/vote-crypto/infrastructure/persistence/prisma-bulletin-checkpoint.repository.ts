/**
 * PrismaBulletinCheckpointRepository — infrastructure adapter implementing the
 * application {@link BulletinCheckpointRepository} port on top of Prisma
 * (data-model.md: `LogCheckpoint`, US-011.3).
 *
 * A checkpoint snapshots the published Merkle root over the encrypted-vote log
 * up to a given `upToSequence`. The `LogCheckpoint` table is APPEND-ONLY at the
 * database level (UPDATE/DELETE rejected by trigger), so {@link save} only ever
 * inserts; {@link findLatest} reads the most recent checkpoint for an election
 * (highest `upToSequence`).
 *
 * Pure persistence concern; the row shape and the port DTO are identical apart
 * from the `BigInt` ↔ `bigint` mapping Prisma already performs, so no separate
 * mapper module is needed.
 */
import { Injectable } from "@nestjs/common";

import { PrismaService } from "../../../../core/infrastructure/persistence";
import type {
  BulletinCheckpoint,
  BulletinCheckpointRepository,
} from "../../application/ports";

@Injectable()
export class PrismaBulletinCheckpointRepository implements BulletinCheckpointRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** Persists a new checkpoint (append-only — insert only). */
  async save(checkpoint: BulletinCheckpoint): Promise<void> {
    await this.prisma.logCheckpoint.create({
      data: {
        id: checkpoint.id,
        electionId: checkpoint.electionId,
        upToSequence: checkpoint.upToSequence,
        merkleRoot: checkpoint.merkleRoot,
        publishedAt: checkpoint.publishedAt,
      },
    });
  }

  /**
   * Returns the most recent checkpoint for an election (highest `upToSequence`),
   * or `null` when none has been published yet.
   */
  async findLatest(electionId: string): Promise<BulletinCheckpoint | null> {
    const row = await this.prisma.logCheckpoint.findFirst({
      where: { electionId },
      orderBy: { upToSequence: "desc" },
    });
    if (row === null) {
      return null;
    }
    return {
      id: row.id,
      electionId: row.electionId,
      upToSequence: row.upToSequence,
      merkleRoot: row.merkleRoot,
      publishedAt: row.publishedAt,
    };
  }
}
