import { describe, it, expect } from "vitest";
import fc from "fast-check";

import { BallotSelectionRules, type BallotSelection } from "../ballot-selection-rules";
import { CandidateRef } from "../value-objects/candidate-ref";

/**
 * P-BV1 — Selection validity (correctness.md).
 *
 * For any selections, `validate` passes IFF every ballot obeys the rule:
 *   - GOVERNOR ≤ 1 pick (or 0 when abstaining),
 *   - COUNCIL ≤ seatCount picks (or 0 when abstaining),
 *   - NoVoteOption is mutually-exclusive with picking a candidate on that ballot.
 *
 * Test Configuration: 300 runs, shrinking enabled. Pure domain logic — no IO.
 */

const candidateRefArb: fc.Arbitrary<CandidateRef> = fc
  .integer({ min: 1, max: 50 })
  .map((n) => CandidateRef.create(`cand-${n}`).unwrap());

// Pick arrays range past the limits so the property exercises both valid and
// invalid cardinalities, and the abstain flags are free to clash with picks.
const ballotSelectionArb: fc.Arbitrary<BallotSelection> = fc.record({
  governorPicks: fc.array(candidateRefArb, { maxLength: 4 }),
  councilPicks: fc.array(candidateRefArb, { maxLength: 6 }),
  govNoVote: fc.boolean(),
  councilNoVote: fc.boolean(),
});

describe("P-BV1: Selection validity", () => {
  it("validate passes iff every ballot obeys the rule", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 3 }), ballotSelectionArb, (seatCount, sel) => {
        const result = BallotSelectionRules.validate(sel, seatCount);
        const governorOk = sel.govNoVote ? sel.governorPicks.length === 0 : sel.governorPicks.length <= 1;
        const councilOk = sel.councilNoVote ? sel.councilPicks.length === 0 : sel.councilPicks.length <= seatCount;
        expect(result.isOk()).toBe(governorOk && councilOk);
      }),
      { numRuns: 300 },
    );
  });

  it("rejects abstain combined with any candidate pick on the same ballot", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 3 }),
        fc.array(candidateRefArb, { minLength: 1, maxLength: 4 }),
        fc.array(candidateRefArb, { minLength: 1, maxLength: 4 }),
        (seatCount, govPicks, councilPicks) => {
          // Abstaining on a ballot while still picking there must be rejected.
          expect(
            BallotSelectionRules.validate(
              { governorPicks: govPicks, councilPicks: [], govNoVote: true, councilNoVote: false },
              seatCount,
            ).isErr(),
          ).toBe(true);
          expect(
            BallotSelectionRules.validate(
              { governorPicks: [], councilPicks, govNoVote: false, councilNoVote: true },
              seatCount,
            ).isErr(),
          ).toBe(true);
        },
      ),
      { numRuns: 300 },
    );
  });

  it("rejects COUNCIL picks that exceed seatCount", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 3 }), (seatCount) => {
        const tooMany = Array.from({ length: seatCount + 1 }, (_unused, i) =>
          CandidateRef.create(`cand-${i + 1}`).unwrap(),
        );
        const result = BallotSelectionRules.validate(
          { governorPicks: [], councilPicks: tooMany, govNoVote: false, councilNoVote: false },
          seatCount,
        );
        expect(result.isErr()).toBe(true);
      }),
      { numRuns: 300 },
    );
  });
});
