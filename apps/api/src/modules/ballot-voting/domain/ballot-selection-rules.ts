/**
 * BallotSelectionRules — pure domain service validating a voter's selections
 * across the GOVERNOR and COUNCIL ballots (US-007.4 / US-008, property P-BV1).
 *
 * Rules:
 *   - GOVERNOR: at most one candidate pick.
 *   - COUNCIL : at most `seatCount` candidate picks, where `seatCount ∈ [1, 3]`.
 *   - NoVote  : an abstain choice (`NoVoteOption`) on a ballot is mutually
 *               exclusive with picking any candidate on that same ballot — i.e.
 *               if the voter abstains, they must pick zero candidates there.
 *
 * Validation is total and returns a {@link Result} — never throws (corrections.md).
 * Pure TypeScript — no framework / IO imports.
 */

import { Result, ok, err } from "../../../core/domain";

import { InvalidSelectionError } from "./errors";
import { CandidateRef } from "./value-objects/candidate-ref";

/** Max candidate picks allowed on a GOVERNOR ballot (1 seat, all of Bangkok). */
export const GOVERNOR_MAX_PICKS = 1;

/** Inclusive bounds for a COUNCIL ballot's `seatCount` (1–3 per district). */
export const COUNCIL_MIN_SEATS = 1;
export const COUNCIL_MAX_SEATS = 3;

/**
 * A voter's selections across both ballots. `govNoVote` / `councilNoVote` are
 * the explicit abstain flags (see {@link NoVoteOption}); the pick arrays hold
 * the chosen candidates per ballot.
 */
export type BallotSelection = {
  /** Candidates picked on the GOVERNOR ballot. */
  readonly governorPicks: readonly CandidateRef[];
  /** Candidates picked on the COUNCIL ballot. */
  readonly councilPicks: readonly CandidateRef[];
  /** Whether the voter explicitly abstained on the GOVERNOR ballot. */
  readonly govNoVote: boolean;
  /** Whether the voter explicitly abstained on the COUNCIL ballot. */
  readonly councilNoVote: boolean;
};

/** Pure validator for ballot selections. */
export const BallotSelectionRules = {
  /**
   * Validates `selection` against the GOVERNOR/COUNCIL pick limits and the
   * abstain mutual-exclusivity rule. `seatCount` is the COUNCIL ballot's seat
   * count for the voter's district (1–3).
   *
   * Returns `ok` iff every ballot obeys its rule; otherwise an
   * {@link InvalidSelectionError} describing the violations.
   */
  validate(selection: BallotSelection, seatCount: number): Result<void, InvalidSelectionError> {
    const { governorPicks, councilPicks, govNoVote, councilNoVote } = selection;

    if (!Number.isInteger(seatCount) || seatCount < COUNCIL_MIN_SEATS || seatCount > COUNCIL_MAX_SEATS) {
      return err(
        new InvalidSelectionError("seatCount ของบัตร สก. ต้องเป็นจำนวนเต็ม 1–3", {
          details: { seatCount },
        }),
      );
    }

    // GOVERNOR: abstain ⇒ zero picks (mutually-exclusive); otherwise ≤ 1.
    const governorOk = govNoVote ? governorPicks.length === 0 : governorPicks.length <= GOVERNOR_MAX_PICKS;

    // COUNCIL: abstain ⇒ zero picks (mutually-exclusive); otherwise ≤ seatCount.
    const councilOk = councilNoVote ? councilPicks.length === 0 : councilPicks.length <= seatCount;

    if (governorOk && councilOk) {
      return ok(undefined);
    }

    return err(
      new InvalidSelectionError("ตัวเลือกในบัตรไม่ถูกต้องตามกติกา", {
        details: {
          governorOk,
          councilOk,
          governorPicks: governorPicks.length,
          councilPicks: councilPicks.length,
          govNoVote,
          councilNoVote,
          seatCount,
        },
      }),
    );
  },
} as const;
