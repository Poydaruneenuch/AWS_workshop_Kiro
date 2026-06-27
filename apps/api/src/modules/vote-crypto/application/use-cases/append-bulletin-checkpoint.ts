/**
 * AppendBulletinCheckpoint — publishes a Merkle-root checkpoint over the current
 * encrypted-vote log (US-011.3). The foundation of the public bulletin board:
 * an externally published root lets observers detect tail truncation and verify
 * inclusion against a fixed root (US-015 / US-017).
 *
 * Flow:
 *   1. read the election's log entries in order ({@link EncryptedVoteLogRepository.listEntries});
 *   2. compute the Merkle root over their leaf hashes ({@link ImmutableLogChain.merkleRoot} —
 *      the empty log yields the canonical empty root);
 *   3. persist a {@link BulletinCheckpoint} (`upToSequence` = the tail sequence,
 *      or `0` for an empty log) via {@link BulletinCheckpointRepository.save};
 *   4. return `{ merkleRoot, upToSequence }`.
 *
 * The checkpoint id uses the Web-standard `crypto.randomUUID()` global (Node 20).
 * Orchestration only. Pure TypeScript — no framework / IO imports.
 */
import type { Clock } from "@election/shared-types";

import type { AppError, Result } from "../../../../core/domain";
import { ok } from "../../../../core/domain";
import { ImmutableLogChain } from "../../domain";
import type { BulletinCheckpointRepository, EncryptedVoteLogRepository } from "../ports";

/** Request to publish a checkpoint for an election's encrypted-vote log. */
export interface AppendBulletinCheckpointRequest {
  /** Election whose log is being checkpointed. */
  readonly electionId: string;
}

/** Result of publishing a bulletin checkpoint. */
export interface AppendBulletinCheckpointResult {
  /** Published Merkle root (lowercase-hex). */
  readonly merkleRoot: string;
  /** The checkpoint covers the log up to this sequence as a string (BigInt-safe). */
  readonly upToSequence: string;
}

/** Collaborators required by {@link AppendBulletinCheckpoint}. */
export interface AppendBulletinCheckpointDeps {
  readonly voteLog: EncryptedVoteLogRepository;
  readonly checkpoints: BulletinCheckpointRepository;
  readonly clock: Clock;
}

/** Use case: compute + publish a Merkle-root checkpoint (US-011.3). */
export class AppendBulletinCheckpoint {
  constructor(private readonly deps: AppendBulletinCheckpointDeps) {}

  async execute(
    request: AppendBulletinCheckpointRequest,
  ): Promise<Result<AppendBulletinCheckpointResult, AppError>> {
    const entries = await this.deps.voteLog.listEntries(request.electionId);
    const merkleRoot = ImmutableLogChain.merkleRoot(entries);
    const upToSequence = entries.length === 0 ? 0n : entries[entries.length - 1]!.sequence;

    await this.deps.checkpoints.save({
      id: globalThis.crypto.randomUUID(),
      electionId: request.electionId,
      upToSequence,
      merkleRoot,
      publishedAt: this.deps.clock.now(),
    });

    return ok({ merkleRoot, upToSequence: upToSequence.toString() });
  }
}
