/**
 * PrismaTallyResultRepository — infrastructure adapter implementing the
 * application {@link TallyResultRepository} port on top of Prisma + the
 * foundation {@link UnitOfWork} (components.md — Infrastructure).
 *
 * It persists the {@link TallySession} aggregate (the lifecycle row) and its
 * result entities ({@link TallyResult}, {@link DistrictResult}). The key
 * guarantee is {@link saveDecryptedResults}: the session's `DECRYPTED`
 * transition is written together with the citywide {@link TallyResult} and the
 * per-district {@link DistrictResult}s in ONE unit of work (a single
 * transaction) so a partial write can never leave the count half-persisted.
 *
 * APPEND-ONLY (data-model.md): once the owning session is PUBLISHED the result
 * rows are immutable — a DB trigger rejects UPDATE/DELETE (enforced at the
 * database level, see the counting_results migration). This adapter only ever
 * inserts/updates the result rows BEFORE publish (at DECRYPTED time); the
 * PUBLISHED transition is a session-only update via {@link saveSession}.
 *
 * Row ↔ domain translation is delegated to `counting-results.mapper.ts`.
 */
import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";

import type { Prisma } from "@prisma/client";
import type { UnitOfWork } from "@election/shared-types";

import { PrismaService, fromTransactionContext } from "../../../../core/infrastructure/persistence";
import type {
  PublishedResultsView,
  SaveDecryptedResultsInput,
  TallyResultRepository,
} from "../../application/ports";
import { TallySessionState, type TallySession } from "../../domain";

import {
  serializeCounts,
  toDistrictResultCreateInput,
  toDomainSession,
  toPublishedResultsView,
  toSessionCreateInput,
  toSessionUpdateInput,
  toTallyResultCreateInput,
} from "./counting-results.mapper";

@Injectable()
export class PrismaTallyResultRepository implements TallyResultRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly uow: UnitOfWork,
  ) {}

  /** Loads the {@link TallySession} for an election (rehydrated), or `null`. */
  async loadSession(electionId: string): Promise<TallySession | null> {
    const row = await this.prisma.tallySession.findUnique({ where: { electionId } });
    return row ? toDomainSession(row) : null;
  }

  /**
   * Upserts a {@link TallySession} by its `electionId` (the lifecycle row). Used
   * for the READY / COLLECTING_SHARES / PUBLISHED transitions that carry no
   * result entities.
   */
  async saveSession(session: TallySession): Promise<void> {
    await this.prisma.tallySession.upsert({
      where: { electionId: session.electionId },
      create: toSessionCreateInput(session),
      update: toSessionUpdateInput(session),
    });
  }

  /**
   * Persists a decrypted tally atomically (one unit of work): the session's
   * `DECRYPTED` transition together with the {@link TallyResult} +
   * {@link DistrictResult}s. The result rows become append-only once the session
   * publishes (DB trigger).
   */
  async saveDecryptedResults(input: SaveDecryptedResultsInput): Promise<void> {
    const { session, tallyResult, districtResults } = input;
    await this.uow.run(async (ctx) => {
      const tx = fromTransactionContext(ctx);

      // Session lifecycle row first (DECRYPTED), then the result entities.
      await tx.tallySession.upsert({
        where: { electionId: session.electionId },
        create: toSessionCreateInput(session),
        update: toSessionUpdateInput(session),
      });

      await tx.tallyResult.upsert({
        where: { electionId: tallyResult.electionId },
        create: toTallyResultCreateInput(tallyResult, randomUUID()),
        update: {
          governorCounts: serializeCounts(tallyResult.governorCounts) as unknown as Prisma.InputJsonValue,
          turnout: tallyResult.turnout.value,
          noVoteGovernor: tallyResult.noVoteGovernor.value,
          transcript: tallyResult.transcript.toJSON() as unknown as Prisma.InputJsonValue,
        },
      });

      for (const district of districtResults) {
        await tx.districtResult.upsert({
          where: {
            electionId_districtCode: {
              electionId: district.electionId,
              districtCode: district.districtCode,
            },
          },
          create: toDistrictResultCreateInput(district, randomUUID()),
          update: {
            councilCounts: serializeCounts(district.councilCounts) as unknown as Prisma.InputJsonValue,
            noVoteCouncil: district.noVoteCouncil.value,
          },
        });
      }
    });
  }

  /**
   * Reads the published, identity-free results projection for an election, or
   * `null` when the tally has not been published yet (fail-closed public read).
   */
  async findPublishedResults(electionId: string): Promise<PublishedResultsView | null> {
    const sessionRow = await this.prisma.tallySession.findUnique({ where: { electionId } });
    if (sessionRow === null) {
      return null;
    }
    const session = toDomainSession(sessionRow);
    if (session.state !== TallySessionState.PUBLISHED) {
      return null;
    }

    const tallyRow = await this.prisma.tallyResult.findUnique({ where: { electionId } });
    if (tallyRow === null) {
      return null;
    }
    const districtRows = await this.prisma.districtResult.findMany({
      where: { electionId },
      orderBy: { districtCode: "asc" },
    });

    return toPublishedResultsView(session, tallyRow, districtRows);
  }
}
