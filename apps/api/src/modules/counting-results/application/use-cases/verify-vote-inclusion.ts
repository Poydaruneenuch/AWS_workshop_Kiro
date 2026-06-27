/**
 * VerifyVoteInclusion — individual verifiability (US-015). Given a tracking id
 * (= vote-crypto `voteToken`, MJ-4), it returns proof that the voter's encrypted
 * vote is RECORDED in the bulletin board and INCLUDED under the published Merkle
 * root, plus whether the election has been COUNTED — WITHOUT ever revealing
 * ballot content (US-015.3, P-VC1).
 *
 * Flow:
 *   1. fetch the Merkle inclusion proof ({@link VoteInclusionProofPort}); `null`
 *      → {@link NotFoundError} (the tracking id is not in the log);
 *   2. read the {@link TallySession} to decide `counted` (results PUBLISHED);
 *   3. return `{ recorded, included, counted, inclusionProof }` — hashes only.
 *
 * Orchestration only. Pure TypeScript — no framework / IO imports.
 */
import { AppError, NotFoundError, Result, ok, err } from "../../../../core/domain";
import { TallySessionState } from "../../domain";
import type {
  TallyResultRepository,
  VoteInclusionProofPort,
  VoteInclusionProofView,
} from "../ports";

/** Request to verify a single vote's inclusion (public). */
export interface VerifyVoteInclusionRequest {
  /** Election whose log holds the vote. */
  readonly electionId: string;
  /** Opaque tracking id (= vote-crypto voteToken) to verify. */
  readonly trackingId: string;
}

/** Result of an individual-verifiability check (no ballot content). */
export interface VerifyVoteInclusionResult {
  /** The vote is present in the bulletin board. */
  readonly recorded: true;
  /** The vote is included under the published Merkle root. */
  readonly included: true;
  /** Whether the election's results have been published (counted). */
  readonly counted: boolean;
  /** The Merkle inclusion proof (hashes only — never ballot content). */
  readonly inclusionProof: VoteInclusionProofView;
}

/** Collaborators required by {@link VerifyVoteInclusion}. */
export interface VerifyVoteInclusionDeps {
  readonly inclusion: VoteInclusionProofPort;
  readonly results: TallyResultRepository;
}

/** Use case: prove a single vote's inclusion without revealing content (US-015). */
export class VerifyVoteInclusion {
  constructor(private readonly deps: VerifyVoteInclusionDeps) {}

  async execute(
    request: VerifyVoteInclusionRequest,
  ): Promise<Result<VerifyVoteInclusionResult, AppError>> {
    const inclusionProof = await this.deps.inclusion.getInclusionProof(
      request.electionId,
      request.trackingId,
    );
    if (inclusionProof === null) {
      return err(
        new NotFoundError("ไม่พบ tracking id นี้ใน bulletin board", {
          details: { electionId: request.electionId },
        }),
      );
    }

    const session = await this.deps.results.loadSession(request.electionId);
    const counted = session !== null && session.state === TallySessionState.PUBLISHED;

    return ok({ recorded: true, included: true, counted, inclusionProof });
  }
}
