-- CreateEnum
CREATE TYPE "RegistrationStatus" AS ENUM ('REGISTERED');

-- CreateEnum
CREATE TYPE "VoteChannel" AS ENUM ('ONLINE', 'BOOTH');

-- CreateEnum
CREATE TYPE "VoteCastState" AS ENUM ('PENDING_RECONCILIATION', 'CONFIRMED', 'RECONCILED', 'DUPLICATE_DETECTED');

-- CreateTable
CREATE TABLE "OnlineRegistration" (
    "id" UUID NOT NULL,
    "voterId" UUID NOT NULL,
    "electionId" UUID NOT NULL,
    "status" "RegistrationStatus" NOT NULL,
    "districtCode" TEXT NOT NULL,
    "confirmationRef" TEXT NOT NULL,
    "registeredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OnlineRegistration_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VoteCastStatus" (
    "id" UUID NOT NULL,
    "voterId" UUID NOT NULL,
    "electionId" UUID NOT NULL,
    "channel" "VoteChannel" NOT NULL,
    "state" "VoteCastState" NOT NULL,
    "voteToken" TEXT,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reconciledAt" TIMESTAMP(3),

    CONSTRAINT "VoteCastStatus_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RegistrationWindow" (
    "id" UUID NOT NULL,
    "electionId" UUID NOT NULL,
    "opensAt" TIMESTAMP(3) NOT NULL,
    "closesAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RegistrationWindow_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OnlineRegistration_electionId_idx" ON "OnlineRegistration"("electionId");

-- CreateIndex
CREATE UNIQUE INDEX "OnlineRegistration_voterId_electionId_key" ON "OnlineRegistration"("voterId", "electionId");

-- CreateIndex
CREATE UNIQUE INDEX "VoteCastStatus_voteToken_key" ON "VoteCastStatus"("voteToken");

-- CreateIndex
CREATE INDEX "VoteCastStatus_state_idx" ON "VoteCastStatus"("state");

-- CreateIndex
CREATE UNIQUE INDEX "VoteCastStatus_voterId_electionId_key" ON "VoteCastStatus"("voterId", "electionId");

-- CreateIndex
CREATE UNIQUE INDEX "RegistrationWindow_electionId_key" ON "RegistrationWindow"("electionId");

-- AddForeignKey
ALTER TABLE "OnlineRegistration" ADD CONSTRAINT "OnlineRegistration_voterId_fkey" FOREIGN KEY ("voterId") REFERENCES "Voter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OnlineRegistration" ADD CONSTRAINT "OnlineRegistration_districtCode_fkey" FOREIGN KEY ("districtCode") REFERENCES "District"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VoteCastStatus" ADD CONSTRAINT "VoteCastStatus_voterId_fkey" FOREIGN KEY ("voterId") REFERENCES "Voter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
