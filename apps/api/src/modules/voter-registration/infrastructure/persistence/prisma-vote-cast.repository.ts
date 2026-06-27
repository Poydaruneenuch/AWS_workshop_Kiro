/**
 * PrismaVoteCastRepository — infrastructure adapter implementing the application
 * {@link VoteCastRepository} port on top of Prisma (components.md —
 * Infrastructure).
 *
 * The `unique(voterId, electionId)` constraint is the source of truth for the
 * "one person, one vote" invariant (D3-6, correctness.md P-VR1):
 * {@link insertIfAbsent} is an idempotent insert-or-ignore on that key, so
 * concurrent / retried / multi-channel attempts can never create a second
 * recorded cast.
 *
 * Insert-or-ignore is implemented by attempting the insert and catching the
 * unique-violation (Prisma `P2002`) — on conflict the pre-existing row is
 * loaded and returned with `inserted: false`. This is concurrency-safe: exactly
 * one of N racing inserts wins at the database, the rest fall through to the
 * read. Row ↔ domain translation is delegated to `voter-registration.mapper.ts`.
 */
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { PrismaService } from "../../../../core/infrastructure/persistence";
import type { VoteCastInsertResult, VoteCastRepository } from "../../application/ports";
import { VoteCastState, type VoteCastStatus } from "../../domain";

import {
  toDomainVoteCastStatus,
  toVoteCastCreateInput,
  toVoteCastUpdateInput,
} from "./voter-registration.mapper";

/** Prisma error code raised on a unique-constraint violation. */
const UNIQUE_VIOLATION = "P2002";

@Injectable()
export class PrismaVoteCastRepository implements VoteCastRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Idempotent insert-or-ignore keyed by `unique(voterId, electionId)`. Inserts
   * `status` when absent (`inserted: true`); on a unique violation it leaves the
   * existing row untouched and returns it (`inserted: false`). Never raises a
   * duplicate-key error to the caller — it is the idempotency boundary for
   * MarkVoteCast (P-VR1).
   */
  async insertIfAbsent(status: VoteCastStatus): Promise<VoteCastInsertResult> {
    try {
      const row = await this.prisma.voteCastStatus.create({
        data: toVoteCastCreateInput(status),
      });
      return { inserted: true, current: toDomainVoteCastStatus(row) };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === UNIQUE_VIOLATION) {
        // A cast already exists for (voterId, electionId) — or a racing writer
        // won. Honour the persisted authoritative row.
        const existing = await this.findByVoterAndElection(status.voterId, status.electionId);
        if (existing !== null) {
          return { inserted: false, current: existing };
        }
      }
      throw error;
    }
  }

  /**
   * Loads the cast for `(voterId, electionId)`, or `null` when none exists.
   * Backed by the `unique(voterId, electionId)` index.
   */
  async findByVoterAndElection(
    voterId: string,
    electionId: string,
  ): Promise<VoteCastStatus | null> {
    const row = await this.prisma.voteCastStatus.findUnique({
      where: { voterId_electionId: { voterId, electionId } },
    });
    return row ? toDomainVoteCastStatus(row) : null;
  }

  /**
   * Lists all casts currently in `PENDING_RECONCILIATION`, optionally scoped to a
   * single `electionId` (omit for all elections). Backed by `index(state)`.
   * Ordered by `recordedAt` for a stable, deterministic reconciliation scan.
   */
  async listPending(electionId?: string): Promise<VoteCastStatus[]> {
    const rows = await this.prisma.voteCastStatus.findMany({
      where: {
        state: VoteCastState.PENDING_RECONCILIATION,
        ...(electionId === undefined ? {} : { electionId }),
      },
      orderBy: { recordedAt: "asc" },
    });
    return rows.map(toDomainVoteCastStatus);
  }

  /**
   * Persists a state transition on an existing cast (PENDING → RECONCILED /
   * DUPLICATE_DETECTED). Updates only the mutable fields (state, reconciledAt);
   * identity and immutable columns are left untouched.
   */
  async save(status: VoteCastStatus): Promise<void> {
    await this.prisma.voteCastStatus.update({
      where: { id: status.id },
      data: toVoteCastUpdateInput(status),
    });
  }
}
