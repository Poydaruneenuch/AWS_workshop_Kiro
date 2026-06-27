/**
 * TallyResult — entity holding the citywide GOVERNOR (ผู้ว่าฯ) tally for an
 * election plus turnout / no-vote and the universal-verifiability transcript
 * (US-014.1 / US-014.3). It is the result entity governed by the
 * {@link TallySession} aggregate and is append-only once published.
 *
 * Council (สก.) per-district totals live in sibling {@link DistrictResult}
 * entities; this entity holds the citywide governor counts.
 *
 * Identity: keyed by `electionId` (data-model.md — unique).
 *
 * Pure TypeScript — no framework / IO imports.
 */
import { Entity } from "../../../core/domain";

import { VerificationProof } from "./value-objects/verification-proof";
import { VoteCount } from "./value-objects/vote-count";

/** Fields needed to create / rehydrate a (governor) tally result. */
export interface TallyResultInput {
  /** Election the result belongs to. */
  readonly electionId: string;
  /** Per-candidate governor totals, keyed by opaque candidate id. */
  readonly governorCounts: ReadonlyMap<string, VoteCount>;
  /** Total ballots cast (turnout) for the election. */
  readonly turnout: VoteCount;
  /** Ballots that abstained from the governor vote. */
  readonly noVoteGovernor: VoteCount;
  /** Universal-verifiability transcript (DLEQ proofs + merkle root + metadata). */
  readonly transcript: VerificationProof;
}

/** Entity: the citywide governor tally + turnout / no-vote + transcript. */
export class TallyResult extends Entity<string> {
  private readonly _electionId: string;
  private readonly _governorCounts: ReadonlyMap<string, VoteCount>;
  private readonly _turnout: VoteCount;
  private readonly _noVoteGovernor: VoteCount;
  private readonly _transcript: VerificationProof;

  private constructor(input: TallyResultInput) {
    super(input.electionId);
    this._electionId = input.electionId;
    this._governorCounts = new Map(input.governorCounts);
    this._turnout = input.turnout;
    this._noVoteGovernor = input.noVoteGovernor;
    this._transcript = input.transcript;
  }

  /** Creates a new tally result. */
  static create(input: TallyResultInput): TallyResult {
    return new TallyResult(input);
  }

  /** Rehydrates a tally result from persisted state. */
  static rehydrate(input: TallyResultInput): TallyResult {
    return new TallyResult(input);
  }

  /** Election the result belongs to. */
  get electionId(): string {
    return this._electionId;
  }

  /** Per-candidate governor totals (defensive copy). */
  get governorCounts(): ReadonlyMap<string, VoteCount> {
    return new Map(this._governorCounts);
  }

  /** Total ballots cast (turnout). */
  get turnout(): VoteCount {
    return this._turnout;
  }

  /** Ballots that abstained from the governor vote. */
  get noVoteGovernor(): VoteCount {
    return this._noVoteGovernor;
  }

  /** Universal-verifiability transcript. */
  get transcript(): VerificationProof {
    return this._transcript;
  }

  /** Sum of all per-candidate governor totals (excludes no-vote). */
  totalGovernorVotes(): VoteCount {
    let acc = VoteCount.zero();
    for (const count of this._governorCounts.values()) {
      acc = acc.add(count);
    }
    return acc;
  }

  /**
   * Turnout reconciliation (US-014.1): the per-candidate governor totals plus
   * the governor no-vote count must equal turnout. Backs the P-CR2 turnout
   * invariant `sum(perCandidate) + noVote = ballots`.
   */
  isTurnoutReconciled(): boolean {
    return this.totalGovernorVotes().value + this._noVoteGovernor.value === this._turnout.value;
  }
}
