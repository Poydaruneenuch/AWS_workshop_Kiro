/**
 * PrismaElectionRepository — infrastructure adapter implementing the
 * application {@link ElectionRepositoryPort} on top of Prisma + the foundation
 * {@link PrismaUnitOfWork} (components.md — Infrastructure).
 *
 * Responsibilities:
 *   - Persist / load the {@link Election} aggregate (with its candidates) and
 *     the {@link PollSchedule} aggregate.
 *   - Span the multi-row Election write (election row + N candidate rows) in a
 *     single transaction via the UnitOfWork so the aggregate is saved
 *     atomically. Single-row writes use the shared PrismaService directly.
 *
 * All row ↔ domain translation is delegated to `election.mapper.ts`, keeping
 * this adapter focused on IO and transaction boundaries. This is the only
 * election-admin class allowed to touch Prisma (Clean Architecture: the
 * domain/application layers depend on the port, never on this adapter).
 */
import { Injectable } from "@nestjs/common";

import {
  PrismaService,
  PrismaUnitOfWork,
  fromTransactionContext,
} from "../../../../core/infrastructure/persistence";
import type { ElectionRepositoryPort } from "../../application/ports";
import type { Election, PollSchedule } from "../../domain";
import { ElectionStatus } from "../../domain";

import {
  toCandidateCreateManyInput,
  toDomainElection,
  toDomainPollSchedule,
  toElectionCreateInput,
  toElectionUpdateInput,
  toPollScheduleCreateInput,
  toPollScheduleUpdateInput,
  toPrismaElectionStatus,
} from "./election.mapper";

@Injectable()
export class PrismaElectionRepository implements ElectionRepositoryPort {
  constructor(
    private readonly prisma: PrismaService,
    private readonly uow: PrismaUnitOfWork,
  ) {}

  /**
   * Inserts or updates an {@link Election} and replaces its candidate set so the
   * persisted rows mirror the aggregate. Runs inside a UnitOfWork transaction
   * because it spans multiple writes (election row + candidate rows).
   */
  async saveElection(election: Election): Promise<void> {
    await this.uow.run(async (ctx) => {
      const tx = fromTransactionContext(ctx);

      await tx.election.upsert({
        where: { id: election.id },
        create: toElectionCreateInput(election),
        update: toElectionUpdateInput(election),
      });

      // Replace the candidate set: candidate ids are stable (carried from the
      // aggregate), so delete-then-insert keeps the rows in sync with the
      // aggregate without orphaning removed candidates.
      await tx.candidate.deleteMany({ where: { electionId: election.id } });

      const candidates = election.candidates;
      if (candidates.length > 0) {
        await tx.candidate.createMany({
          data: candidates.map((candidate) => toCandidateCreateManyInput(election.id, candidate)),
        });
      }
    });
  }

  /** Loads an {@link Election} (with candidates) by id, or `null` when absent. */
  async loadElection(electionId: string): Promise<Election | null> {
    const row = await this.prisma.election.findUnique({
      where: { id: electionId },
      include: { candidates: true },
    });
    return row ? toDomainElection(row, row.candidates) : null;
  }

  /**
   * Loads the single `ACTIVE` election (most recently created if more than one
   * were ever active), or `null` when none is active.
   */
  async findActiveElection(): Promise<Election | null> {
    const row = await this.prisma.election.findFirst({
      where: { status: toPrismaElectionStatus(ElectionStatus.ACTIVE) },
      include: { candidates: true },
      orderBy: { createdAt: "desc" },
    });
    return row ? toDomainElection(row, row.candidates) : null;
  }

  /** Inserts or updates a {@link PollSchedule} (single-row upsert by id). */
  async savePollSchedule(schedule: PollSchedule): Promise<void> {
    await this.prisma.pollSchedule.upsert({
      where: { id: schedule.id },
      create: toPollScheduleCreateInput(schedule),
      update: toPollScheduleUpdateInput(schedule),
    });
  }

  /** Loads a {@link PollSchedule} by its own id, or `null` when absent. */
  async loadPollSchedule(scheduleId: string): Promise<PollSchedule | null> {
    const row = await this.prisma.pollSchedule.findUnique({ where: { id: scheduleId } });
    return row ? toDomainPollSchedule(row) : null;
  }

  /** Loads the {@link PollSchedule} owned by `electionId`, or `null` when none. */
  async loadPollScheduleByElection(electionId: string): Promise<PollSchedule | null> {
    const row = await this.prisma.pollSchedule.findUnique({ where: { electionId } });
    return row ? toDomainPollSchedule(row) : null;
  }
}
