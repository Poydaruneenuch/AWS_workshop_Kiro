/**
 * ElectionAdminConfigQueryBinding — implements counting-results' CONSUMED
 * {@link CountingElectionConfigQueryPort} by delegating to election-admin's
 * PROVIDED `ElectionConfigQueryPort` (the `ELECTION_CONFIG_QUERY` provider). It
 * is the cross-unit seam that lets counting-results read poll status (the
 * no-decrypt-before-close guard, US-013.1 / P-CR3) and the canonical
 * per-candidate column ordering (MJ-3 alignment) without crossing another
 * unit's DB boundary.
 *
 * SHAPE ADAPTATION:
 *   - poll status — election-admin returns `{ state, isVotingOpen }`;
 *     counting-results wants `{ isVotingOpen, isClosed }`. `isClosed` is derived
 *     as `state === CLOSED` — the poll has ended (terminal), distinct from
 *     `!isVotingOpen` which is ALSO true BEFORE the poll opens (SCHEDULED). This
 *     is the precise precondition threshold decryption fails closed on.
 *   - candidates — election-admin's richer `CandidateView` (party / photoUrl) is
 *     projected down to counting-results' tally-focused `CandidateView`
 *     (`candidateId`, `ballotType`, `districtCode`, `number`, `name`).
 *
 * Outbound/composition adapter — framework imports are allowed here; it depends
 * only on the two abstract port contracts + election-admin's domain enums.
 */
import { BallotType, PollScheduleState } from "../../../election-admin/domain";
import type {
  CandidateView as EaCandidateView,
  ElectionConfigQueryPort as EaElectionConfigQueryPort,
} from "../../../election-admin/application";
import type {
  CandidateView as CountingCandidateView,
  CountingBallotType,
  ElectionConfigQueryPort as CountingElectionConfigQueryPort,
  PollStatusView as CountingPollStatusView,
} from "../../application/ports";

/** Maps election-admin's BallotType enum to counting-results' local union. */
function toCountingBallotType(ballotType: BallotType): CountingBallotType {
  return ballotType === BallotType.GOVERNOR ? "GOVERNOR" : "COUNCIL";
}

/** Projects an election-admin candidate into counting-results' tally view. */
function toCountingCandidate(candidate: EaCandidateView): CountingCandidateView {
  return {
    candidateId: candidate.candidateId,
    ballotType: toCountingBallotType(candidate.ballotType),
    districtCode: candidate.districtCode,
    number: candidate.number,
    name: candidate.name,
  };
}

/** counting-results `ElectionConfigQueryPort` backed by election-admin's query. */
export class ElectionAdminConfigQueryBinding
  implements CountingElectionConfigQueryPort
{
  constructor(private readonly upstream: EaElectionConfigQueryPort) {}

  /**
   * Returns counting-results' poll status for `electionId` at `now`. `isClosed`
   * is `true` ONLY once the poll has CLOSED (terminal) — not before it opens.
   */
  async getPollStatus(electionId: string, now: Date): Promise<CountingPollStatusView> {
    const status = await this.upstream.getPollStatus(electionId, now);
    return {
      isVotingOpen: status.isVotingOpen,
      isClosed: status.state === PollScheduleState.CLOSED,
    };
  }

  /** Returns the district's ballots projected into counting-results' candidate view. */
  async getCandidates(districtCode: string): Promise<readonly CountingCandidateView[]> {
    const candidates = await this.upstream.getCandidates(districtCode);
    return candidates.map(toCountingCandidate);
  }
}
