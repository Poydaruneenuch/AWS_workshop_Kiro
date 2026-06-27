-- CreateEnum
CREATE TYPE "TallySessionState" AS ENUM ('READY', 'COLLECTING_SHARES', 'DECRYPTED', 'PUBLISHED');

-- CreateTable
CREATE TABLE "TallySession" (
    "id" UUID NOT NULL,
    "electionId" UUID NOT NULL,
    "state" "TallySessionState" NOT NULL,
    "threshold" INTEGER NOT NULL,
    "trusteeCount" INTEGER NOT NULL,
    "merkleRoot" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decryptedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "TallySession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "KeyShareSubmission" (
    "id" UUID NOT NULL,
    "electionId" UUID NOT NULL,
    "trusteeId" TEXT NOT NULL,
    "partialPayload" JSONB NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KeyShareSubmission_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TallyResult" (
    "id" UUID NOT NULL,
    "electionId" UUID NOT NULL,
    "governorCounts" JSONB NOT NULL,
    "turnout" INTEGER NOT NULL,
    "noVoteGovernor" INTEGER NOT NULL,
    "transcript" JSONB NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TallyResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DistrictResult" (
    "id" UUID NOT NULL,
    "electionId" UUID NOT NULL,
    "districtCode" TEXT NOT NULL,
    "councilCounts" JSONB NOT NULL,
    "noVoteCouncil" INTEGER NOT NULL,

    CONSTRAINT "DistrictResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ElectionThresholdKey" (
    "id" UUID NOT NULL,
    "electionId" UUID NOT NULL,
    "publicKeyHex" TEXT NOT NULL,
    "threshold" INTEGER NOT NULL,
    "trusteeCount" INTEGER NOT NULL,
    "sharePublics" JSONB NOT NULL,
    "encryptedShares" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ElectionThresholdKey_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TallySession_electionId_key" ON "TallySession"("electionId");

-- CreateIndex
CREATE INDEX "TallySession_state_idx" ON "TallySession"("state");

-- CreateIndex
CREATE INDEX "KeyShareSubmission_electionId_idx" ON "KeyShareSubmission"("electionId");

-- CreateIndex
CREATE UNIQUE INDEX "KeyShareSubmission_electionId_trusteeId_key" ON "KeyShareSubmission"("electionId", "trusteeId");

-- CreateIndex
CREATE UNIQUE INDEX "TallyResult_electionId_key" ON "TallyResult"("electionId");

-- CreateIndex
CREATE INDEX "DistrictResult_electionId_idx" ON "DistrictResult"("electionId");

-- CreateIndex
CREATE UNIQUE INDEX "DistrictResult_electionId_districtCode_key" ON "DistrictResult"("electionId", "districtCode");

-- CreateIndex
CREATE UNIQUE INDEX "ElectionThresholdKey_electionId_key" ON "ElectionThresholdKey"("electionId");

-- ---------------------------------------------------------------------------
-- Append-only protection for "TallyResult" / "DistrictResult" AFTER publish
-- ---------------------------------------------------------------------------
-- Published results are immutable evidence and MUST be append-only once the
-- owning election's count has been PUBLISHED (data-model.md — TallyResult /
-- DistrictResult business rules; mirrors the foundation AuditEntry guard and the
-- vote-crypto ImmutableLogEntry guard). The result rows are inserted at DECRYPTED
-- time (still mutable for a re-tally before publish); once the corresponding
-- "TallySession" reaches state 'PUBLISHED', any UPDATE or DELETE is rejected at
-- the database level so the guarantee holds regardless of the calling code path.

COMMENT ON TABLE "TallyResult" IS 'Decrypted citywide governor tally + turnout/no-vote + universal-verifiability transcript. APPEND-ONLY after publish: UPDATE/DELETE are rejected by trigger function counting_result_append_only_guard() once the owning TallySession is PUBLISHED. See data-model.md (counting-results).';
COMMENT ON TABLE "DistrictResult" IS 'Decrypted per-district council tally. APPEND-ONLY after publish: UPDATE/DELETE are rejected by trigger function counting_result_append_only_guard() once the owning TallySession is PUBLISHED. See data-model.md (counting-results).';

CREATE OR REPLACE FUNCTION counting_result_append_only_guard()
    RETURNS trigger AS $$
DECLARE
    v_election_id UUID;
    v_state "TallySessionState";
BEGIN
    -- OLD is available for both UPDATE and DELETE (the operations we guard).
    v_election_id := OLD."electionId";

    SELECT "state" INTO v_state
        FROM "TallySession"
        WHERE "electionId" = v_election_id;

    IF v_state = 'PUBLISHED' THEN
        RAISE EXCEPTION '"%" is append-only after publish: % is not permitted for a PUBLISHED election', TG_TABLE_NAME, TG_OP
            USING ERRCODE = 'restrict_violation';
    END IF;

    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER tally_result_no_update_after_publish
    BEFORE UPDATE ON "TallyResult"
    FOR EACH ROW EXECUTE FUNCTION counting_result_append_only_guard();

CREATE TRIGGER tally_result_no_delete_after_publish
    BEFORE DELETE ON "TallyResult"
    FOR EACH ROW EXECUTE FUNCTION counting_result_append_only_guard();

CREATE TRIGGER district_result_no_update_after_publish
    BEFORE UPDATE ON "DistrictResult"
    FOR EACH ROW EXECUTE FUNCTION counting_result_append_only_guard();

CREATE TRIGGER district_result_no_delete_after_publish
    BEFORE DELETE ON "DistrictResult"
    FOR EACH ROW EXECUTE FUNCTION counting_result_append_only_guard();
