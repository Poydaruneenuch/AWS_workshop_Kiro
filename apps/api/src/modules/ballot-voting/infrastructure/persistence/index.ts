/**
 * ballot-voting/infrastructure/persistence — barrel.
 *
 * Exposes the Prisma-backed persistence adapters (implementing the application
 * repository ports) and their shared row ↔ domain mapper. Wired to the ports at
 * the module composition root (Phase 5).
 *
 *   - PrismaBallotSessionRepository → BallotSessionRepository (unique(voterId, electionId))
 *   - PrismaVotingReceiptRepository → VotingReceiptRepository  (unique(ballotSessionId), unique(trackingId))
 *   - PrismaSealedBallotRepository  → SealedBallotRepository   (transient; unique(ballotSessionId))
 */
export { PrismaBallotSessionRepository } from "./prisma-ballot-session.repository";
export { PrismaVotingReceiptRepository } from "./prisma-voting-receipt.repository";
export { PrismaSealedBallotRepository } from "./prisma-sealed-ballot.repository";
export * as ballotVotingMapper from "./ballot-voting.mapper";
