/**
 * GetInclusionProof — produces a Merkle inclusion proof for a single
 * `voteToken` against the current encrypted-vote log (enables individual
 * verifiability, US-015).
 *
 * Flow:
 *   1. read the election's log entries in order ({@link EncryptedVoteLogRepository.listEntries});
 *   2. find the entry whose `voteToken` matches; absent → {@link NotFoundError};
 *   3. return `{ root, proof, leafHash }` via {@link ImmutableLogChain} —
 *      `root` = the current Merkle root, `proof` = the sibling path, `leafHash`
 *      = the proven leaf's hash.
 *
 * SECRECY: the proof reveals ONLY hashes + the opaque token — never the ballot
 * content (P-VC1 / P-VC3). Orchestration only. Pure TypeScript — no framework /
 * IO imports.
 */
import type { ProofPath } from "@election/crypto";

import type { AppError, Result } from "../../../../core/domain";
import { NotFoundError, err, ok } from "../../../../core/domain";
import { ImmutableLogChain } from "../../domain";
import type { EncryptedVoteLogRepository } from "../ports";

/** Request for a vote's inclusion proof. */
export interface GetInclusionProofRequest {
  /** Election whose log holds the vote. */
  readonly electionId: string;
  /** Opaque vote token to prove inclusion of. */
  readonly voteToken: string;
}

/** Result: a Merkle inclusion proof anchored to the current root. */
export interface GetInclusionProofResult {
  /** Current Merkle root (lowercase-hex) the proof verifies against. */
  readonly root: string;
  /** Sibling path proving the leaf's inclusion. */
  readonly proof: ProofPath;
  /** The proven leaf's hash (lowercase-hex). */
  readonly leafHash: string;
}

/** Collaborators required by {@link GetInclusionProof}. */
export interface GetInclusionProofDeps {
  readonly voteLog: EncryptedVoteLogRepository;
}

/** Use case: build a Merkle inclusion proof for a vote token (US-015). */
export class GetInclusionProof {
  constructor(private readonly deps: GetInclusionProofDeps) {}

  async execute(
    request: GetInclusionProofRequest,
  ): Promise<Result<GetInclusionProofResult, AppError>> {
    const entries = await this.deps.voteLog.listEntries(request.electionId);
    const index = entries.findIndex((entry) => entry.voteToken === request.voteToken);
    if (index === -1) {
      return err(
        new NotFoundError("ไม่พบบัตรเข้ารหัสตาม voteToken ที่ระบุ", {
          details: { electionId: request.electionId, voteToken: request.voteToken },
        }),
      );
    }

    return ok({
      root: ImmutableLogChain.merkleRoot(entries),
      proof: ImmutableLogChain.inclusionProof(index, entries),
      leafHash: entries[index]!.leafHash,
    });
  }
}
