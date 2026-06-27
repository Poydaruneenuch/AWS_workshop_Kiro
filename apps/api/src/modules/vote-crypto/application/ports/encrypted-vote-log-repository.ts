/**
 * EncryptedVoteLogRepository (consumed) — the atomic encrypted-vote + immutable
 * log store (data-model.md: `EncryptedVote` + `ImmutableLogEntry`, written in
 * ONE transaction).
 *
 * The application layer treats append as a single black-box operation: the
 * infrastructure adapter (Wave 4, Prisma + UnitOfWork) owns the sequencing,
 * hash-chaining, and idempotency. The use case never opens a transaction or
 * computes a sequence itself — it just hands over a fully-built
 * {@link EncryptedVote} and receives the resulting {@link ImmutableLogEntry}.
 *
 * Pure TypeScript — no framework / IO imports.
 */
import type { EncryptedVote, ImmutableLogEntry } from "../../domain";

/** Outcome of {@link EncryptedVoteLogRepository.appendAtomic}. */
export interface AppendAtomicResult {
  /**
   * `true` when this call inserted a NEW vote+entry; `false` when a row with the
   * same `voteToken` already existed (insert-or-ignore on `unique(voteToken)` —
   * idempotency, D3-7). When `false`, {@link entry} is the EXISTING entry.
   */
  readonly inserted: boolean;
  /** The newly-created (or pre-existing, when `inserted=false`) log entry. */
  readonly entry: ImmutableLogEntry;
}

/** Atomic encrypted-vote + append-only log store (consumed by vote-crypto). */
export interface EncryptedVoteLogRepository {
  /**
   * Within ONE transaction: read the current tail (max sequence + its
   * `entryHash`, or genesis for an empty log), derive the next
   * {@link ImmutableLogEntry} (`sequence = tail + 1`, `prevHash = tail.entryHash`)
   * from `vote.toLeafPayload()`, and insert BOTH the `EncryptedVote` row and the
   * `ImmutableLogEntry` row with an insert-or-ignore on `unique(voteToken)`
   * (idempotency, D3-7).
   *
   * On a pre-existing `voteToken`, returns `{ inserted: false, entry }` with the
   * EXISTING entry (no new write). The application must NOT re-publish / re-audit
   * in that case.
   */
  appendAtomic(vote: EncryptedVote): Promise<AppendAtomicResult>;

  /** Loads an encrypted vote by its opaque token, or `null` if absent. */
  findByVoteToken(voteToken: string): Promise<EncryptedVote | null>;

  /**
   * Reader for counting / verification: all log entries for an election, in
   * ascending `sequence` order (Merkle root + inclusion proofs).
   */
  listEntries(electionId: string): Promise<ImmutableLogEntry[]>;

  /** Reader: the log entry for a single `voteToken`, or `null` if absent. */
  getEntryByVoteToken(voteToken: string): Promise<ImmutableLogEntry | null>;
}
