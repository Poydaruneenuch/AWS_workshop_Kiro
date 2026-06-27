/**
 * VoteCryptoInclusionProofBinding — implements counting-results' CONSUMED
 * {@link CountingVoteInclusionProofPort} by delegating to vote-crypto's
 * `GetInclusionProof` use case (individual verifiability, US-015). A voter
 * presents their opaque `trackingId` (= vote-crypto `voteToken`, MJ-4); the
 * binding returns a Merkle inclusion proof against the current encrypted-vote
 * log root, revealing only hashes + the opaque token (P-VC1 / P-VC3).
 *
 * A `NotFoundError` result (the token is not on the bulletin board) is mapped to
 * `null`, as the port contract requires (→ NOT_FOUND at the interface). Any
 * other error propagates (fail-closed).
 *
 * The use case is consumed through a minimal {@link InclusionProofInvoker} seam
 * (mirrors voter-registration's invoker pattern) so this binding never imports
 * the concrete use-case class and stays unit-testable with a fake.
 *
 * Outbound/composition adapter — framework imports are allowed here; it depends
 * only on the abstract contracts.
 */
import { ErrorCode } from "../../../../core/domain";
import type { AppError, Result } from "../../../../core/domain";
import type {
  VoteInclusionProofPort as CountingVoteInclusionProofPort,
  VoteInclusionProofView as CountingVoteInclusionProofView,
} from "../../application/ports";
import type {
  GetInclusionProofRequest,
  GetInclusionProofResult,
} from "../../../vote-crypto/application";

/**
 * Minimal invoker the binding drives — vote-crypto's `GetInclusionProof` use
 * case satisfies it exactly. Kept as an interface so the binding never imports
 * the concrete use case (Clean Architecture) and stays unit-testable.
 */
export interface InclusionProofInvoker {
  execute(
    request: GetInclusionProofRequest,
  ): Promise<Result<GetInclusionProofResult, AppError>>;
}

/** counting-results `VoteInclusionProofPort` backed by vote-crypto's use case. */
export class VoteCryptoInclusionProofBinding
  implements CountingVoteInclusionProofPort
{
  constructor(private readonly inclusionProofUseCase: InclusionProofInvoker) {}

  /**
   * Returns the inclusion proof for `voteToken` in `electionId`'s log, or `null`
   * when the token is not present (NotFoundError → null). Reveals only hashes +
   * the opaque token — never the ballot content.
   */
  async getInclusionProof(
    electionId: string,
    voteToken: string,
  ): Promise<CountingVoteInclusionProofView | null> {
    const result = await this.inclusionProofUseCase.execute({ electionId, voteToken });
    if (result.isErr()) {
      const error = result.unwrapErr();
      if (error.code === ErrorCode.NOT_FOUND) {
        return null;
      }
      throw error;
    }
    const proof = result.unwrap();
    return { root: proof.root, proof: proof.proof, leafHash: proof.leafHash };
  }
}
