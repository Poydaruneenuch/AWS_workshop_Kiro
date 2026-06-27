/**
 * BulletinCheckpointRepository (consumed) — persists published Merkle-root
 * checkpoints of the encrypted-vote log (data-model.md: `LogCheckpoint`,
 * US-011.3). A checkpoint snapshots the root over all leaf hashes up to a given
 * `sequence`, enabling tail-truncation detection and inclusion verification
 * against an externally published root.
 *
 * Append-only at the infrastructure layer (DB trigger/permission, like the
 * foundation audit log). Pure TypeScript — no framework / IO imports.
 */

/** A published Merkle-root checkpoint over the encrypted-vote log. */
export interface BulletinCheckpoint {
  /** Checkpoint identifier (PK). */
  readonly id: string;
  /** Election the checkpoint covers. */
  readonly electionId: string;
  /** The checkpoint covers all log entries up to (and including) this sequence. */
  readonly upToSequence: bigint;
  /** Merkle root (lowercase-hex) over the covered leaf hashes. */
  readonly merkleRoot: string;
  /** When the checkpoint was published. */
  readonly publishedAt: Date;
}

/** Append-only store of published checkpoints (consumed by vote-crypto). */
export interface BulletinCheckpointRepository {
  /** Persists a new checkpoint (append-only). */
  save(checkpoint: BulletinCheckpoint): Promise<void>;

  /** Returns the most recent checkpoint for an election, or `null` if none. */
  findLatest(electionId: string): Promise<BulletinCheckpoint | null>;
}
