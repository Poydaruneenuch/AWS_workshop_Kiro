/**
 * vote-crypto/infrastructure/persistence — barrel.
 *
 * Exposes the Prisma-backed persistence adapters (implementing the application
 * repository / reader ports) and their shared row ↔ domain mapper. Wired to the
 * ports at the module composition root (Phase 5).
 *
 *   - PrismaEncryptedVoteLogRepository → EncryptedVoteLogRepository (atomic
 *     vote + append-only log; insert-or-ignore on unique(voteToken)) AND
 *     EncryptedVoteReaderPort (identity-free reader for counting-results)
 *   - PrismaBulletinCheckpointRepository → BulletinCheckpointRepository
 *     (append-only published Merkle-root checkpoints)
 */
export { PrismaEncryptedVoteLogRepository } from "./prisma-encrypted-vote-log.repository";
export { PrismaBulletinCheckpointRepository } from "./prisma-bulletin-checkpoint.repository";
export * as voteCryptoMapper from "./vote-crypto.mapper";
