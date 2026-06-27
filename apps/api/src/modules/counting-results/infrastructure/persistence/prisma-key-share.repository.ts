/**
 * PrismaKeyShareRepository — infrastructure adapter implementing the application
 * {@link KeyShareRepository} port on top of Prisma (components.md —
 * Infrastructure; data-model.md — KeyShareSubmission).
 *
 * IDEMPOTENCY (insert-or-ignore on `unique(electionId, trusteeId)`): {@link save}
 * inserts a trustee's submission once per election. A replayed submission (same
 * `(electionId, trusteeId)`) hits the unique constraint and raises Prisma
 * `P2002`; we catch it and return `{ inserted: false }` so the use case does NOT
 * re-advance the session / re-audit (mirrors the insert-or-ignore contract the
 * vote-crypto log repository uses for `voteToken`).
 *
 * The partial decryptions + DLEQ proofs are stored in the `partialPayload` JSON
 * column (points as compressed hex, proofs as decimal-string scalars) via the
 * shared `counting-results.mapper.ts`. A single insert is atomic on its own, so
 * no UnitOfWork is needed here.
 */
import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";

import { PrismaService } from "../../../../core/infrastructure/persistence";
import type { KeyShareRepository, SaveKeyShareResult } from "../../application/ports";
import type { KeyShareSubmission } from "../../domain";

import { toDomainKeyShareSubmission, toKeyShareCreateInput } from "./counting-results.mapper";

/** Prisma error code raised on a unique-constraint violation. */
const UNIQUE_VIOLATION = "P2002";

@Injectable()
export class PrismaKeyShareRepository implements KeyShareRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Insert-or-ignore on `unique(electionId, trusteeId)`. Returns
   * `{ inserted: false }` when a submission for that trustee already exists
   * (idempotent replay — the existing row stands).
   */
  async save(submission: KeyShareSubmission): Promise<SaveKeyShareResult> {
    try {
      await this.prisma.keyShareSubmission.create({
        data: toKeyShareCreateInput(submission, randomUUID()),
      });
      return { inserted: true };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === UNIQUE_VIOLATION) {
        // A submission for this (electionId, trusteeId) already exists — no-op.
        return { inserted: false };
      }
      throw error;
    }
  }

  /** Lists every trustee submission for an election (for combination at tally). */
  async listByElection(electionId: string): Promise<KeyShareSubmission[]> {
    const rows = await this.prisma.keyShareSubmission.findMany({
      where: { electionId },
      orderBy: { submittedAt: "asc" },
    });
    return rows.map(toDomainKeyShareSubmission);
  }

  /**
   * Counts the DISTINCT trustees that have submitted for an election. The
   * `unique(electionId, trusteeId)` constraint guarantees one row per trustee,
   * so a plain row count is exactly the distinct-trustee count.
   */
  async countByElection(electionId: string): Promise<number> {
    return this.prisma.keyShareSubmission.count({ where: { electionId } });
  }
}
