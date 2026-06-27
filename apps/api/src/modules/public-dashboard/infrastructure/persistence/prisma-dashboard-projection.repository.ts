/**
 * PrismaDashboardProjectionRepository — infrastructure adapter implementing the
 * application {@link ResultsProjectionRepository} port on top of Prisma (the
 * durable `DashboardResults` read-model table, one row per `electionId`).
 *
 * `save` is an UPSERT keyed by the unique `electionId` and is therefore
 * idempotent (P-PD3): saving the same projection repeatedly leaves a single row
 * carrying the latest snapshot — never a duplicate. A plain upsert (no unit of
 * work) suffices: the projection is a single-row write with no cross-table
 * invariant (mirrors counting-results `saveSession`).
 *
 * It persists ONLY the identity-free {@link PublicResultsView} (the projector
 * whitelist output) — never source PII / ballot content. Row ↔ domain
 * translation is delegated to `dashboard-results.mapper.ts`.
 *
 * Infrastructure layer — Prisma / NestJS imports are allowed here; the
 * domain / application layers depend only on the abstract port.
 */
import { Injectable } from "@nestjs/common";

import { PrismaService } from "../../../../core/infrastructure/persistence";
import type { ResultsProjectionRepository } from "../../application";
import type { PublicResultsView } from "../../domain";

import { toCreateInput, toUpdateInput, toView } from "./dashboard-results.mapper";

@Injectable()
export class PrismaDashboardProjectionRepository implements ResultsProjectionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Returns the durable projection for `electionId`, or `null` when no row has
   * been persisted yet (results not published / not refreshed — fail-closed).
   */
  async findByElection(electionId: string): Promise<PublicResultsView | null> {
    const row = await this.prisma.dashboardResults.findUnique({ where: { electionId } });
    return row === null ? null : toView(row);
  }

  /**
   * Upserts the projection keyed by `view.electionId`. Idempotent: re-saving an
   * equal view yields a single row with an identical stored snapshot (P-PD3).
   */
  async save(view: PublicResultsView): Promise<void> {
    await this.prisma.dashboardResults.upsert({
      where: { electionId: view.electionId },
      create: toCreateInput(view),
      update: toUpdateInput(view),
    });
  }
}
