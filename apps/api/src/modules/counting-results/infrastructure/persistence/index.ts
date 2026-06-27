/**
 * counting-results/infrastructure/persistence — barrel.
 *
 * Exposes the Prisma-backed persistence adapters (implementing the application
 * repository ports), their shared row ↔ domain mapper, and the DI tokens the
 * composition root (Wave 6 / Phase 6) binds them to.
 *
 *   - PrismaTallyResultRepository → TallyResultRepository (session + results;
 *     saveDecryptedResults is atomic via the foundation UnitOfWork; results are
 *     append-only after publish — DB trigger)
 *   - PrismaKeyShareRepository    → KeyShareRepository (trustee partials + DLEQ;
 *     insert-or-ignore on unique(electionId, trusteeId))
 */
export { PrismaTallyResultRepository } from "./prisma-tally-result.repository";
export { PrismaKeyShareRepository } from "./prisma-key-share.repository";
export { TALLY_RESULT_REPOSITORY, KEY_SHARE_REPOSITORY } from "./persistence.tokens";
export * as countingResultsMapper from "./counting-results.mapper";
