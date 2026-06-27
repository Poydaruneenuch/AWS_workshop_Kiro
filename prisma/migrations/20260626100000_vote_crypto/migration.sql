-- vote-crypto unit migration — encrypted votes + tamper-evident immutable log.
-- Identifiers match Prisma's default (quoted) naming so this hand-written
-- migration mirrors `prisma migrate dev` output for prisma/schema.prisma.
--
-- CRITICAL — UNLINKABILITY (US-012.1 / P-VC1): "EncryptedVote" carries NO
-- voterId / nationalIdHash / ballotSessionId column and NO FK to "Voter" /
-- "BallotSession". Its only locator is the opaque "voteToken"; "districtCode"
-- is a bare string snapshot (NOT a relation to "District").

-- CreateTable
CREATE TABLE "EncryptedVote" (
    "id" UUID NOT NULL,
    "voteToken" TEXT NOT NULL,
    "electionId" UUID NOT NULL,
    "districtCode" TEXT NOT NULL,
    "ciphertext" JSONB NOT NULL,
    "proof" JSONB NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EncryptedVote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImmutableLogEntry" (
    "sequence" BIGSERIAL NOT NULL,
    "voteToken" TEXT NOT NULL,
    "leafHash" TEXT NOT NULL,
    "prevHash" TEXT NOT NULL,
    "entryHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImmutableLogEntry_pkey" PRIMARY KEY ("sequence")
);

-- CreateTable
CREATE TABLE "LogCheckpoint" (
    "id" UUID NOT NULL,
    "electionId" UUID NOT NULL,
    "upToSequence" BIGINT NOT NULL,
    "merkleRoot" TEXT NOT NULL,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LogCheckpoint_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EncryptedVote_voteToken_key" ON "EncryptedVote"("voteToken");

-- CreateIndex
CREATE INDEX "EncryptedVote_electionId_districtCode_idx" ON "EncryptedVote"("electionId", "districtCode");

-- CreateIndex
CREATE UNIQUE INDEX "ImmutableLogEntry_voteToken_key" ON "ImmutableLogEntry"("voteToken");

-- CreateIndex
CREATE INDEX "LogCheckpoint_electionId_upToSequence_idx" ON "LogCheckpoint"("electionId", "upToSequence");

-- ---------------------------------------------------------------------------
-- Append-only protection for "ImmutableLogEntry"
-- ---------------------------------------------------------------------------
-- The encrypted-vote log is a tamper-evident hash chain and MUST be append-only
-- (data-model.md — ImmutableLogEntry business rules, P-VC2). Reject UPDATE and
-- DELETE at the database level so the constraint holds regardless of the
-- calling code path (mirrors the foundation AuditEntry guard).
COMMENT ON TABLE "ImmutableLogEntry" IS 'Append-only encrypted-vote log (tamper-evident hash chain). UPDATE and DELETE are rejected by trigger function immutable_log_entry_append_only_guard(); inserts only. See data-model.md (vote-crypto).';

CREATE OR REPLACE FUNCTION immutable_log_entry_append_only_guard()
    RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION '"ImmutableLogEntry" is append-only: % is not permitted', TG_OP
        USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER immutable_log_entry_no_update
    BEFORE UPDATE ON "ImmutableLogEntry"
    FOR EACH ROW EXECUTE FUNCTION immutable_log_entry_append_only_guard();

CREATE TRIGGER immutable_log_entry_no_delete
    BEFORE DELETE ON "ImmutableLogEntry"
    FOR EACH ROW EXECUTE FUNCTION immutable_log_entry_append_only_guard();

-- ---------------------------------------------------------------------------
-- Append-only protection for "LogCheckpoint"
-- ---------------------------------------------------------------------------
-- Published Merkle-root checkpoints are immutable evidence and MUST be
-- append-only (data-model.md — LogCheckpoint business rules). Reject UPDATE and
-- DELETE at the database level (mirrors the foundation AuditEntry guard).
COMMENT ON TABLE "LogCheckpoint" IS 'Append-only published Merkle-root checkpoints. UPDATE and DELETE are rejected by trigger function log_checkpoint_append_only_guard(); inserts only. See data-model.md (vote-crypto).';

CREATE OR REPLACE FUNCTION log_checkpoint_append_only_guard()
    RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION '"LogCheckpoint" is append-only: % is not permitted', TG_OP
        USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER log_checkpoint_no_update
    BEFORE UPDATE ON "LogCheckpoint"
    FOR EACH ROW EXECUTE FUNCTION log_checkpoint_append_only_guard();

CREATE TRIGGER log_checkpoint_no_delete
    BEFORE DELETE ON "LogCheckpoint"
    FOR EACH ROW EXECUTE FUNCTION log_checkpoint_append_only_guard();

-- COMMENT ON TABLE "EncryptedVote" documents the unlinkability guarantee.
COMMENT ON TABLE "EncryptedVote" IS 'Encrypted ballots stored WITHOUT any identity link (US-012.1 / P-VC1): NO voterId / nationalIdHash / ballotSessionId column and NO FK to Voter / BallotSession. Locator is the opaque voteToken; districtCode is a bare string snapshot. See data-model.md (vote-crypto).';
