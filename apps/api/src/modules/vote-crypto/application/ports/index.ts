/**
 * Barrel for vote-crypto application ports. Pure TypeScript — no framework / IO
 * imports.
 *
 * Consumed ports (implemented by infrastructure / upstream units):
 *   - ElectionKeyProviderPort     (Wave 5 dev stub; later counting-results/admin)
 *   - EncryptedVoteLogRepository   (Wave 4 Prisma + UnitOfWork — atomic append)
 *   - BulletinCheckpointRepository (Wave 4 Prisma — published Merkle roots)
 *
 * Provided-for-downstream port (vote-crypto's infra implements; consumed by
 * counting-results — foundation integration.md):
 *   - EncryptedVoteReaderPort
 */

// Consumed ports.
export type {
  ElectionKeyProviderPort,
  ElectionPublicKeyView,
} from "./election-key-provider-port";
export type {
  EncryptedVoteLogRepository,
  AppendAtomicResult,
} from "./encrypted-vote-log-repository";
export type {
  BulletinCheckpointRepository,
  BulletinCheckpoint,
} from "./bulletin-checkpoint-repository";

// Provided-for-downstream port (counting-results consumes).
export type {
  EncryptedVoteReaderPort,
  EncryptedVoteReaderRecord,
} from "./encrypted-vote-reader-port";
