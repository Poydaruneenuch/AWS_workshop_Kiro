/**
 * ResultsProjectionRepository (CONSUMED) — the durable read-model store for the
 * public results projection (US-022.1 / US-022.3). A Wave-3/4 infrastructure
 * adapter (`PrismaDashboardProjectionRepository`) implements it over the durable
 * `DashboardResults` table, one row per `electionId`.
 *
 * `save` is an UPSERT keyed by `view.electionId` and MUST be idempotent: saving
 * the same projection repeatedly leaves the stored row identical (P-PD3). The
 * repository persists ONLY the identity-free {@link PublicResultsView} — never
 * source PII / ballot content.
 *
 * Pure TypeScript — no framework / IO imports.
 */
import type { PublicResultsView } from "../../domain";

/** Durable store for the public results projection (cache-aside backing store). */
export interface ResultsProjectionRepository {
  /**
   * Returns the durable projection for `electionId`, or `null` when no
   * projection has been persisted yet (results not published / not refreshed).
   */
  findByElection(electionId: string): Promise<PublicResultsView | null>;

  /**
   * Upserts the projection keyed by `view.electionId`. Idempotent: re-saving an
   * equal view yields an identical stored row (P-PD3).
   */
  save(view: PublicResultsView): Promise<void>;
}
