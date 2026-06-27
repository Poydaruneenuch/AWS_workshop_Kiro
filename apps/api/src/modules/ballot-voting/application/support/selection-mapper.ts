/**
 * toBallotSelection — maps the raw, transport-shaped {@link BallotChoice}[]
 * (per-ballot candidate ids + abstain flag) into the domain
 * {@link BallotSelection} the {@link BallotSelectionRules} and
 * {@link BallotSession} operate on.
 *
 * Total and non-throwing: returns a {@link Result}. It rejects malformed input
 * (unknown / duplicate ballot kind, blank candidate id) as an
 * {@link InvalidSelectionError} — the *rule* checks (pick limits, abstain
 * exclusivity) are left to {@link BallotSelectionRules}.
 *
 * Pure TypeScript — no framework / IO imports.
 */

import { AppError, Result, ok, err } from "../../../../core/domain";
import { BallotKind, CandidateRef, InvalidSelectionError } from "../../domain";
import type { BallotSelection } from "../../domain";
import type { BallotChoice } from "../ports";

/** Builds candidate refs for one ballot, surfacing any blank id as an error. */
function toCandidateRefs(
  candidateIds: readonly string[],
  kind: BallotKind,
): Result<CandidateRef[], AppError> {
  const refs: CandidateRef[] = [];
  for (const candidateId of candidateIds) {
    const ref = CandidateRef.create(candidateId);
    if (ref.isErr()) {
      return err(
        new InvalidSelectionError("รหัสผู้สมัครในบัตรไม่ถูกต้อง", {
          details: { kind, candidateId },
        }),
      );
    }
    refs.push(ref.unwrap());
  }
  return ok(refs);
}

/**
 * Converts `choices` into a domain {@link BallotSelection}. A ballot kind absent
 * from `choices` defaults to "no picks, not abstaining". A kind appearing twice
 * is rejected.
 */
export function toBallotSelection(
  choices: readonly BallotChoice[],
): Result<BallotSelection, AppError> {
  let governorPicks: readonly CandidateRef[] = [];
  let councilPicks: readonly CandidateRef[] = [];
  let govNoVote = false;
  let councilNoVote = false;
  let sawGovernor = false;
  let sawCouncil = false;

  for (const choice of choices) {
    const refs = toCandidateRefs(choice.candidateIds, choice.kind);
    if (refs.isErr()) {
      return err(refs.unwrapErr());
    }

    if (choice.kind === BallotKind.GOVERNOR) {
      if (sawGovernor) {
        return err(
          new InvalidSelectionError("มีบัตรผู้ว่าฯ ซ้ำในคำขอ", { details: { kind: choice.kind } }),
        );
      }
      sawGovernor = true;
      governorPicks = refs.unwrap();
      govNoVote = choice.noVote;
    } else if (choice.kind === BallotKind.COUNCIL) {
      if (sawCouncil) {
        return err(
          new InvalidSelectionError("มีบัตร สก. ซ้ำในคำขอ", { details: { kind: choice.kind } }),
        );
      }
      sawCouncil = true;
      councilPicks = refs.unwrap();
      councilNoVote = choice.noVote;
    } else {
      return err(
        new InvalidSelectionError("ชนิดบัตรไม่ถูกต้อง", { details: { kind: choice.kind } }),
      );
    }
  }

  return ok({ governorPicks, councilPicks, govNoVote, councilNoVote });
}
