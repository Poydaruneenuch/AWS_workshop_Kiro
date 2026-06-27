/**
 * election-admin/infrastructure/persistence — barrel.
 *
 * Exposes the Prisma-backed persistence adapter (implements the application
 * {@link ElectionRepositoryPort}) and its row ↔ domain mapper. Wired to the port
 * at the module composition root (Phase 5).
 */
export { PrismaElectionRepository } from "./prisma-election.repository";
export * as electionMapper from "./election.mapper";
