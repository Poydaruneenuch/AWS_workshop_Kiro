/**
 * ElectionConfigQueryPort — the *provided* in-process sync port that other
 * units (ballot-voting, counting-results) consume to read election
 * configuration and poll status.
 *
 * Unlike the consumed ports (repository / scheduler / metrics) this contract is
 * *implemented* inside the election-admin application layer
 * (`ElectionConfigQuery`, task 2.3) and exported for cross-unit use. Keeping the
 * contract here (application layer) lets consumers depend on a stable interface
 * while the implementation reuses the pure {@link PollWindowPolicy}.
 *
 * Pure TypeScript — no framework / IO imports.
 */

import type { BallotType, PollScheduleState } from "../../domain";

/** A read-model projection of a candidate on the ballot. */
export interface CandidateView {
  /** Candidate identifier. */
  readonly candidateId: string;
  /** Ballot the candidate stands on. */
  readonly ballotType: BallotType;
  /** District code (null for GOVERNOR). */
  readonly districtCode: string | null;
  /** Candidate number on the ballot. */
  readonly number: number;
  /** Candidate display name. */
  readonly name: string;
  /** Party affiliation, or null. */
  readonly party: string | null;
  /** Photo URL, or null. */
  readonly photoUrl: string | null;
}

/** A read-model projection of an election's current poll status. */
export interface PollStatusView {
  /** Current {@link PollScheduleState}. */
  readonly state: PollScheduleState;
  /**
   * Whether voting is open *right now* — the {@link PollWindowPolicy} decision
   * for the supplied instant (state OPEN and `now` within the window).
   */
  readonly isVotingOpen: boolean;
}

/**
 * Synchronous, in-process query contract consumed by ballot-voting and
 * counting-results.
 */
export interface ElectionConfigQueryPort {
  /**
   * Returns the candidates that appear on a voter's ballots in `districtCode`:
   * the citywide GOVERNOR candidates plus the COUNCIL candidates for that
   * district. Returns an empty list when no election is active.
   */
  getCandidates(districtCode: string): Promise<readonly CandidateView[]>;

  /**
   * Returns the poll status for `electionId` evaluated at `now`. The caller
   * supplies `now` (from the {@link Clock}) so the decision stays deterministic.
   */
  getPollStatus(electionId: string, now: Date): Promise<PollStatusView>;
}
