-- election-admin migration — Election, Candidate, PollSchedule (+ enums).
-- Identifiers match Prisma's default (quoted) naming so this hand-written
-- migration mirrors `prisma migrate dev` output for prisma/schema.prisma
-- (no drift). References the foundation shared kernel "District".

-- CreateEnum
CREATE TYPE "BallotType" AS ENUM ('GOVERNOR', 'COUNCIL');

-- CreateEnum
CREATE TYPE "ElectionStatus" AS ENUM ('DRAFT', 'CONFIGURED', 'ACTIVE', 'CLOSED');

-- CreateEnum
CREATE TYPE "PollScheduleState" AS ENUM ('SCHEDULED', 'OPEN', 'PAUSED', 'CLOSED');

-- CreateTable
CREATE TABLE "Election" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "status" "ElectionStatus" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Election_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Candidate" (
    "id" UUID NOT NULL,
    "electionId" UUID NOT NULL,
    "ballotType" "BallotType" NOT NULL,
    "districtCode" TEXT,
    "number" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "party" TEXT,
    "photoUrl" TEXT,

    CONSTRAINT "Candidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PollSchedule" (
    "id" UUID NOT NULL,
    "electionId" UUID NOT NULL,
    "openAt" TIMESTAMP(3) NOT NULL,
    "closeAt" TIMESTAMP(3) NOT NULL,
    "state" "PollScheduleState" NOT NULL,
    "pausedAt" TIMESTAMP(3),

    CONSTRAINT "PollSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Election_status_idx" ON "Election"("status");

-- CreateIndex
CREATE INDEX "Candidate_electionId_ballotType_districtCode_idx" ON "Candidate"("electionId", "ballotType", "districtCode");

-- CreateIndex
CREATE UNIQUE INDEX "Candidate_electionId_ballotType_districtCode_number_key" ON "Candidate"("electionId", "ballotType", "districtCode", "number");

-- CreateIndex
CREATE UNIQUE INDEX "PollSchedule_electionId_key" ON "PollSchedule"("electionId");

-- AddForeignKey
ALTER TABLE "Candidate" ADD CONSTRAINT "Candidate_electionId_fkey" FOREIGN KEY ("electionId") REFERENCES "Election"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Candidate" ADD CONSTRAINT "Candidate_districtCode_fkey" FOREIGN KEY ("districtCode") REFERENCES "District"("code") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PollSchedule" ADD CONSTRAINT "PollSchedule_electionId_fkey" FOREIGN KEY ("electionId") REFERENCES "Election"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
