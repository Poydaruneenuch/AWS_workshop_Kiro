/**
 * ElectionConfigQueryPort (CONSUMED) — the read-only, in-process projection of
 * election configuration + poll status that election-admin PROVIDES and
 * counting-results CONSUMES (mirrors ballot-voting's consumption). The shape is
 * re-declared here so the application layer programs against a LOCAL contract;
 * the composition root (Wave 5) binds it to election-admin's
 * `ELECTION_CONFIG_QUERY` token, adapting election-admin's view into this one.
 *
 * counting-results uses it for two things:
 *   1. the no-decrypt-before-close guard (US-013.1 / P-CR3) — `getPollStatus`
 *      must report the poll CLOSED before any threshold decryption;
 *   2. the canonical per-candidate column ordering — `getCandidates` supplies the
 *      ordered candidate set so the homomorphic indicator-vector columns map back
 *      to candidate ids deterministically (the same order vote-crypto encodes,
 *      MJ-3 / Wave 5 coordination).
 *
 * Pure TypeScript — no framework / IO imports.
 */

/** Ballot a candidate stands on (local union — no cross-module enum import). */
export type CountingBallotType = "GOVERNOR" | "COUNCIL";

/** Read-model projection of a candidate (the column-ordering source). */
export interface CandidateView {
  /** Opaque candidate identifier (the tally key). */
  readonly candidateId: string;
  /** Ballot the candidate stands on. */
  readonly ballotType: CountingBallotType;
  /** District code (`null` for the citywide GOVERNOR race). */
  readonly districtCode: string | null;
  /** Candidate number on the ballot — the deterministic column order. */
  readonly number: number;
  /** Candidate display name (optional enrichment for the published view). */
  readonly name: string;
}

/** Read-model projection of an election's current poll status. */
export interface PollStatusView {
  /** Whether voting is open right now (a ballot may still be cast). */
  readonly isVotingOpen: boolean;
  /**
   * Whether the poll has CLOSED — the precondition for threshold decryption.
   * Distinct from `!isVotingOpen` (which is also true BEFORE the poll opens);
   * counting is fail-closed and decrypts only once this is `true` (US-013.1).
   */
  readonly isClosed: boolean;
}

/** Synchronous, in-process election-config query CONSUMED by counting-results. */
export interface ElectionConfigQueryPort {
  /**
   * Returns the poll status for `electionId` evaluated at `now` (the caller
   * supplies `now` from the {@link Clock} so the decision stays deterministic).
   */
  getPollStatus(electionId: string, now: Date): Promise<PollStatusView>;

  /**
   * Returns the candidates on a voter's ballots in `districtCode`: the citywide
   * GOVERNOR candidates plus the COUNCIL candidates for that district. Used to
   * derive the per-candidate column ordering. Empty when no election is active.
   */
  getCandidates(districtCode: string): Promise<readonly CandidateView[]>;
}
