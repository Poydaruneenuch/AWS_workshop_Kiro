-- Initial migration — foundation shared kernel + cross-cutting tables.
-- Identifiers match Prisma's default (quoted) naming so this hand-written
-- migration mirrors `prisma migrate dev` output for prisma/schema.prisma.

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('VOTER', 'EC_ADMIN', 'OBSERVER', 'PUBLIC');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "ActorType" AS ENUM ('VOTER', 'EC_ADMIN', 'OBSERVER', 'SYSTEM');

-- CreateTable
CREATE TABLE "District" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "seatCount" INTEGER NOT NULL,

    CONSTRAINT "District_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "Voter" (
    "id" UUID NOT NULL,
    "nationalIdHash" TEXT NOT NULL,
    "districtCode" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Voter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserAccount" (
    "id" UUID NOT NULL,
    "subject" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "status" "UserStatus" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditEntry" (
    "id" BIGSERIAL NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorType" "ActorType" NOT NULL,
    "action" TEXT NOT NULL,
    "entityRef" TEXT,
    "prevHash" TEXT NOT NULL,
    "entryHash" TEXT NOT NULL,
    "metadata" JSONB,

    CONSTRAINT "AuditEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutboxEvent" (
    "id" UUID NOT NULL,
    "eventName" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),

    CONSTRAINT "OutboxEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Voter_nationalIdHash_key" ON "Voter"("nationalIdHash");

-- CreateIndex
CREATE INDEX "Voter_districtCode_idx" ON "Voter"("districtCode");

-- CreateIndex
CREATE UNIQUE INDEX "UserAccount_subject_key" ON "UserAccount"("subject");

-- CreateIndex
CREATE INDEX "UserAccount_role_idx" ON "UserAccount"("role");

-- CreateIndex
CREATE INDEX "AuditEntry_occurredAt_idx" ON "AuditEntry"("occurredAt");

-- CreateIndex
CREATE INDEX "AuditEntry_action_idx" ON "AuditEntry"("action");

-- CreateIndex
CREATE INDEX "OutboxEvent_publishedAt_idx" ON "OutboxEvent"("publishedAt");

-- AddForeignKey
ALTER TABLE "Voter" ADD CONSTRAINT "Voter_districtCode_fkey" FOREIGN KEY ("districtCode") REFERENCES "District"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Append-only protection for "AuditEntry"
-- ---------------------------------------------------------------------------
-- The audit log is a tamper-evident hash chain and MUST be append-only
-- (data-model.md — AuditEntry business rules). Reject UPDATE and DELETE at the
-- database level so the constraint holds regardless of the calling code path.
COMMENT ON TABLE "AuditEntry" IS 'Append-only audit log (tamper-evident hash chain). UPDATE and DELETE are rejected by trigger function audit_entry_append_only_guard(); inserts only. See data-model.md (foundation).';

CREATE OR REPLACE FUNCTION audit_entry_append_only_guard()
    RETURNS trigger AS $$
BEGIN
    RAISE EXCEPTION '"AuditEntry" is append-only: % is not permitted', TG_OP
        USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_entry_no_update
    BEFORE UPDATE ON "AuditEntry"
    FOR EACH ROW EXECUTE FUNCTION audit_entry_append_only_guard();

CREATE TRIGGER audit_entry_no_delete
    BEFORE DELETE ON "AuditEntry"
    FOR EACH ROW EXECUTE FUNCTION audit_entry_append_only_guard();
