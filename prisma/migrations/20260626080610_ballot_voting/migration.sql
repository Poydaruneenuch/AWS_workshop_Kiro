-- CreateEnum
CREATE TYPE "BallotSessionStatus" AS ENUM ('DRAFT', 'CONFIRMED');

-- CreateTable
CREATE TABLE "BallotSession" (
    "id" UUID NOT NULL,
    "voterId" UUID NOT NULL,
    "electionId" UUID NOT NULL,
    "districtCode" TEXT NOT NULL,
    "status" "BallotSessionStatus" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedAt" TIMESTAMP(3),

    CONSTRAINT "BallotSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VotingReceipt" (
    "id" UUID NOT NULL,
    "ballotSessionId" UUID NOT NULL,
    "trackingId" TEXT NOT NULL,
    "confirmedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VotingReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SealedBallot" (
    "id" UUID NOT NULL,
    "ballotSessionId" UUID NOT NULL,
    "payload" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SealedBallot_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "BallotSession_status_idx" ON "BallotSession"("status");

-- CreateIndex
CREATE UNIQUE INDEX "BallotSession_voterId_electionId_key" ON "BallotSession"("voterId", "electionId");

-- CreateIndex
CREATE UNIQUE INDEX "VotingReceipt_ballotSessionId_key" ON "VotingReceipt"("ballotSessionId");

-- CreateIndex
CREATE UNIQUE INDEX "VotingReceipt_trackingId_key" ON "VotingReceipt"("trackingId");

-- CreateIndex
CREATE UNIQUE INDEX "SealedBallot_ballotSessionId_key" ON "SealedBallot"("ballotSessionId");

-- CreateIndex
CREATE INDEX "SealedBallot_createdAt_idx" ON "SealedBallot"("createdAt");

-- AddForeignKey
ALTER TABLE "BallotSession" ADD CONSTRAINT "BallotSession_voterId_fkey" FOREIGN KEY ("voterId") REFERENCES "Voter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BallotSession" ADD CONSTRAINT "BallotSession_districtCode_fkey" FOREIGN KEY ("districtCode") REFERENCES "District"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VotingReceipt" ADD CONSTRAINT "VotingReceipt_ballotSessionId_fkey" FOREIGN KEY ("ballotSessionId") REFERENCES "BallotSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
