/**
 * NoVoteOption — value object representing the explicit
 * "ไม่ประสงค์ลงคะแนน" (abstain) choice on a given ballot.
 *
 * It is mutually exclusive with picking any candidate on the same ballot
 * (enforced by {@link BallotSelectionRules}, P-BV1). Modelling it as a value
 * object — rather than a bare boolean — keeps the abstain choice a first-class
 * part of the ballot vocabulary (US-007: ตัวเลือก "ไม่ประสงค์ลงคะแนน").
 *
 * Immutable. Pure TypeScript — no framework / IO imports.
 */

import { ValueObject } from "../../../../core/domain";

import { BallotKind } from "../ballot-kind";

type NoVoteOptionProps = {
  readonly ballotKind: BallotKind;
};

/** Immutable "no vote / abstain" choice for a specific ballot kind. */
export class NoVoteOption extends ValueObject<NoVoteOptionProps> {
  private constructor(props: NoVoteOptionProps) {
    super(props);
  }

  /** The ballot kind this abstain choice applies to. */
  get ballotKind(): BallotKind {
    return this.props.ballotKind;
  }

  /** The abstain option for the GOVERNOR ballot. */
  static governor(): NoVoteOption {
    return new NoVoteOption({ ballotKind: BallotKind.GOVERNOR });
  }

  /** The abstain option for the COUNCIL ballot. */
  static council(): NoVoteOption {
    return new NoVoteOption({ ballotKind: BallotKind.COUNCIL });
  }

  /** The abstain option for the given ballot kind. */
  static for(ballotKind: BallotKind): NoVoteOption {
    return new NoVoteOption({ ballotKind });
  }

  override toString(): string {
    return `NoVote(${this.props.ballotKind})`;
  }
}
