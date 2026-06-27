/**
 * vote-crypto/domain — encrypted-vote model (Clean Architecture innermost
 * layer). Pure TypeScript: no framework / IO imports. Reuses foundation
 * primitives (Result, AppError, Entity, AggregateRoot, DomainEvent) and the
 * pure `@election/crypto` ballot primitives — never duplicates them.
 *
 * Public surface (consumed by Wave 3 application use cases —
 * SubmitEncryptedVote / GetElectionEncryptionKey / AppendBulletinCheckpoint /
 * GetInclusionProof):
 *   - EncryptedVote aggregate (root of EncryptedVoteLog — NO identity field)
 *   - ImmutableLogEntry entity (+ GENESIS_PREV_HEX) — tamper-evident chain link
 *   - Value objects: VoteToken (anonymous), EncryptedBallot, BallotProof, MerkleRootVo
 *   - Pure services: BallotEncryptionVerifier (P-VC4), ImmutableLogChain (P-VC2),
 *     IdentityLinkageGuard (P-VC1 / US-012.3)
 *   - Domain event: crypto.vote.submitted (payload { voteToken, occurredAt } only)
 *   - Domain errors: InvalidBallotProofError, MalformedCiphertextError,
 *     IdentityLinkageDeniedError (semantic AppError subtypes mapped to HTTP later)
 */

// Aggregate root + entity
export { EncryptedVote } from "./encrypted-vote";
export type { EncryptedVoteInput } from "./encrypted-vote";
export { ImmutableLogEntry, GENESIS_PREV_HEX } from "./immutable-log-entry";
export type { ImmutableLogEntryProps, ImmutableLogEntryCreateInput } from "./immutable-log-entry";

// Value objects
export { VoteToken, EncryptedBallot, BallotProof, MerkleRootVo } from "./value-objects";
export type { GovernorCiphertext, GovernorProof } from "./value-objects";

// Pure domain services
export {
  BallotEncryptionVerifier,
  ImmutableLogChain,
  IdentityLinkageGuard,
} from "./services";
export type {
  BallotEncryptionVerifyInput,
  AppendInput,
  IdentityLinkageAttempt,
} from "./services";

// Domain event
export { CryptoVoteSubmittedEvent } from "./events";
export type { CryptoVoteSubmittedPayload, CryptoVoteSubmittedEnvelope } from "./events";

// Domain errors
export { InvalidBallotProofError, MalformedCiphertextError, IdentityLinkageDeniedError } from "./errors";
