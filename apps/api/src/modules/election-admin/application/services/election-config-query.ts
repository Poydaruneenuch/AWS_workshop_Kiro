/**
 * ElectionConfigQuery — the application-layer implementation of the *provided*
 * sync port {@link ElectionConfigQueryPort}, consumed in-process by other units
 * (ballot-voting, counting-results).
 *
 * Reads through the {@link ElectionRepositoryPort} and reuses the pure
 * {@link PollWindowPolicy} for the open/closed decision, so the cross-unit
 * contract and the property-tested rule (P-EA1) stay in lock-step.
 *
 * Pure TypeScript — no framework / IO imports.
 */

import { NotFoundError } from "../../../../core/domain";
import { BallotType, PollWindowPolicy } from "../../domain";
import type { Candidate } from "../../domain";
import type {
  CandidateView,
  ElectionConfigQueryPort,
  ElectionRepositoryPort,
  PollStatusView,
} from "../ports";

/** Reads election configuration and poll status for consuming units. */
export class ElectionConfigQuery implements ElectionConfigQueryPort {
  constructor(private readonly repository: ElectionRepositoryPort) {}

  /**
   * Returns the ballots a voter in `districtCode` sees: the citywide GOVERNOR
   * candidates plus the COUNCIL candidates for that district. Empty when no
   * election is active.
   */
  async getCandidates(districtCode: string): Promise<readonly CandidateView[]> {
    const election = await this.repository.findActiveElection();
    if (election === null) {
      return [];
    }

    return election.candidates
      .filter(
        (candidate) =>
          candidate.ballotType === BallotType.GOVERNOR ||
          (candidate.ballotType === BallotType.COUNCIL && candidate.districtCode === districtCode),
      )
      .map((candidate) => this.toView(candidate));
  }

  /**
   * Returns the poll status for `electionId` at `now`. Throws
   * {@link NotFoundError} when the election has no schedule.
   */
  async getPollStatus(electionId: string, now: Date): Promise<PollStatusView> {
    const schedule = await this.repository.loadPollScheduleByElection(electionId);
    if (schedule === null) {
      throw new NotFoundError("ไม่พบตารางเปิด-ปิดหีบสำหรับการเลือกตั้งนี้", { details: { electionId } });
    }

    return {
      state: schedule.state,
      isVotingOpen: PollWindowPolicy.isVotingOpen(schedule, now),
    };
  }

  private toView(candidate: Candidate): CandidateView {
    return {
      candidateId: candidate.id,
      ballotType: candidate.ballotType,
      districtCode: candidate.districtCode,
      number: candidate.number,
      name: candidate.name,
      party: candidate.party,
      photoUrl: candidate.photoUrl,
    };
  }
}
