/**
 * dashboard-results.mapper — pure translation between the Prisma
 * `DashboardResults` projection row and the public-dashboard domain
 * {@link PublicResultsView} read model.
 *
 * The durable row stores the WHOLE identity-free {@link PublicResultsView} as
 * its `snapshot` JSON column (the projection the public API serves verbatim), so
 * a round-trip is loss-free and re-saving an equal view yields an identical row
 * (P-PD3). The `publishedAt` / `lastUpdatedAt` / `sourceVersion` columns are
 * derived from the view for queryability — the `snapshot` remains the source of
 * truth on read.
 *
 * The snapshot is produced exclusively by the domain `PublicResultsProjector`
 * whitelist, so it never contains PII / ballot content / identity — this mapper
 * only serializes / deserializes it (it adds nothing and copies nothing extra).
 *
 * Infrastructure layer — Prisma imports are allowed here; the domain /
 * application layers never import this file.
 */
import { randomUUID } from "node:crypto";

import type { DashboardResults as DashboardResultsRow, Prisma } from "@prisma/client";

import type { PublicResultsView } from "../../domain";

/** Parses an ISO-8601 `publishedAt` into a `Date`, or `null` when absent/invalid. */
function publishedAtDate(view: PublicResultsView): Date | null {
  if (view.publishedAt === undefined) {
    return null;
  }
  const ms = Date.parse(view.publishedAt);
  return Number.isNaN(ms) ? null : new Date(ms);
}

/** Full insert payload for a fresh {@link DashboardResultsRow} (new PK). */
export function toCreateInput(view: PublicResultsView): Prisma.DashboardResultsUncheckedCreateInput {
  return {
    id: randomUUID(),
    electionId: view.electionId,
    snapshot: view as unknown as Prisma.InputJsonValue,
    publishedAt: publishedAtDate(view),
    lastUpdatedAt: new Date(view.lastUpdatedAt),
    sourceVersion: null,
  };
}

/**
 * Mutable fields of a {@link DashboardResultsRow} for an UPSERT update (the
 * snapshot + its derived columns; never the PK or `electionId`). Idempotent:
 * re-applying an equal view rewrites identical values (P-PD3).
 */
export function toUpdateInput(view: PublicResultsView): Prisma.DashboardResultsUncheckedUpdateInput {
  return {
    snapshot: view as unknown as Prisma.InputJsonValue,
    publishedAt: publishedAtDate(view),
    lastUpdatedAt: new Date(view.lastUpdatedAt),
  };
}

/**
 * Rebuilds the domain {@link PublicResultsView} from a persisted row. The
 * `snapshot` column is the authoritative projection (written by the projector
 * whitelist), so it is deserialized verbatim.
 */
export function toView(row: DashboardResultsRow): PublicResultsView {
  return row.snapshot as unknown as PublicResultsView;
}
