/**
 * vote-crypto/application — use cases, ports (consumed + provided-for-downstream),
 * application errors, and event-envelope glue (Clean Architecture application
 * layer).
 *
 * Pure TypeScript: depends only on this unit's `domain`, the foundation
 * `core/domain` primitives, the shared-kernel port interfaces
 * (`@election/shared-types`), and the pure `@election/crypto` types referenced
 * in port/use-case signatures. No framework / IO imports (ESLint-enforced).
 *
 * Public surface:
 *   - Consumed ports: ElectionKeyProviderPort, EncryptedVoteLogRepository,
 *     BulletinCheckpointRepository
 *   - Provided-for-downstream port: EncryptedVoteReaderPort (counting-results)
 *   - Use cases: SubmitEncryptedVote, GetElectionEncryptionKey,
 *     AppendBulletinCheckpoint, GetInclusionProof (+ Request/Result/Deps types)
 *   - Application error: ElectionKeyUnavailableError
 *   - Event-envelope mapping helper (toEventEnvelope)
 */

// Ports (consumed + provided-for-downstream contracts).
export type {
  ElectionKeyProviderPort,
  ElectionPublicKeyView,
  EncryptedVoteLogRepository,
  AppendAtomicResult,
  BulletinCheckpointRepository,
  BulletinCheckpoint,
  EncryptedVoteReaderPort,
  EncryptedVoteReaderRecord,
} from "./ports";

// Use cases.
export {
  SubmitEncryptedVote,
  GetElectionEncryptionKey,
  AppendBulletinCheckpoint,
  GetInclusionProof,
} from "./use-cases";
export type {
  SubmitEncryptedVoteRequest,
  SubmitEncryptedVoteResult,
  SubmitEncryptedVoteDeps,
  SubmitEncryptedVoteCiphertext,
  SubmitEncryptedVoteProof,
  SubmitEncryptedVoteAllowed,
  GetElectionEncryptionKeyRequest,
  GetElectionEncryptionKeyResult,
  GetElectionEncryptionKeyDeps,
  AppendBulletinCheckpointRequest,
  AppendBulletinCheckpointResult,
  AppendBulletinCheckpointDeps,
  GetInclusionProofRequest,
  GetInclusionProofResult,
  GetInclusionProofDeps,
} from "./use-cases";

// Application errors (orchestration-level; mapped to HTTP at the interface layer).
export { ElectionKeyUnavailableError } from "./errors";

// Application glue.
export { toEventEnvelope, ENCRYPTED_VOTE_AGGREGATE_TYPE } from "./support/event-envelope";
