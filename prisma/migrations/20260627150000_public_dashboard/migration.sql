-- public-dashboard unit — public results read model (projection)
--
-- Adds the DashboardResults projection table (data-model.md — public-dashboard):
-- a denormalized, identity-free public snapshot of an election's published count,
-- built from counting-results' provided ResultsQueryPort on
-- `counting.results.published`. One row per electionId (unique), upserted
-- idempotently (P-PD3). This is a REFRESHABLE read model (not append-only
-- evidence — the source of truth lives in counting-results), so unlike
-- TallyResult / DistrictResult it intentionally carries NO append-only trigger.

-- CreateTable
CREATE TABLE "DashboardResults" (
    "id" UUID NOT NULL,
    "electionId" UUID NOT NULL,
    "snapshot" JSONB NOT NULL,
    "publishedAt" TIMESTAMP(3),
    "lastUpdatedAt" TIMESTAMP(3) NOT NULL,
    "sourceVersion" TEXT,

    CONSTRAINT "DashboardResults_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DashboardResults_electionId_key" ON "DashboardResults"("electionId");

COMMENT ON TABLE "DashboardResults" IS 'Public dashboard results projection (read model, US-022). Identity-free PublicResultsView snapshot upserted per electionId on counting.results.published. NOT the source of truth and NOT append-only — a refreshable projection. See data-model.md (public-dashboard).';
