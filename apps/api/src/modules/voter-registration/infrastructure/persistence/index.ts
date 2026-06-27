/**
 * voter-registration/infrastructure/persistence — barrel.
 *
 * Exposes the Prisma-backed persistence adapters (implementing the application
 * repository ports) and their shared row ↔ domain mapper. Wired to the ports at
 * the module composition root (Phase 5).
 *
 *   - PrismaVoterRepository              → VoterRepository
 *   - PrismaRegistrationRepository       → RegistrationRepository
 *   - PrismaVoteCastRepository           → VoteCastRepository
 *   - PrismaRegistrationWindowRepository → RegistrationWindowRepository
 */
export { PrismaVoterRepository } from "./prisma-voter.repository";
export { PrismaRegistrationRepository } from "./prisma-registration.repository";
export { PrismaVoteCastRepository } from "./prisma-vote-cast.repository";
export { PrismaRegistrationWindowRepository } from "./prisma-registration-window.repository";
export * as voterRegistrationMapper from "./voter-registration.mapper";
