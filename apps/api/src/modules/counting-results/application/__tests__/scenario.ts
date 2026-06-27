/**
 * Shared two-district tally scenario for the counting-results application tests.
 *
 * Districts BKK-01 / BKK-02; citywide governor candidates G1, G2; council
 * candidates C11/C12 (BKK-01) and C21/C22 (BKK-02). Four ballots produce a known
 * ground-truth tally:
 *   - governor: G1 = 2 (A, C), G2 = 1 (B), no-vote = 1 (D); turnout 4
 *   - BKK-01 (2 ballots): C11 = 1 (B), C12 = 1 (A), no-vote = 0
 *   - BKK-02 (2 ballots): C21 = 1 (C), C22 = 0, no-vote = 1 (D)
 */
import type { CandidateView } from "../ports";
import type { RaceConfig } from "../support/tally-aggregation";
import type { BallotSpec } from "./fakes";

export const DISTRICT_1 = "BKK-01";
export const DISTRICT_2 = "BKK-02";

/** Candidate read-model for one race entry. */
function governor(candidateId: string, number: number): CandidateView {
  return { candidateId, ballotType: "GOVERNOR", districtCode: null, number, name: candidateId };
}

function council(candidateId: string, districtCode: string, number: number): CandidateView {
  return { candidateId, ballotType: "COUNCIL", districtCode, number, name: candidateId };
}

/** Candidate lists keyed by district (governor citywide + the district council). */
export const CANDIDATES_BY_DISTRICT: ReadonlyMap<string, readonly CandidateView[]> = new Map([
  [
    DISTRICT_1,
    [governor("G1", 1), governor("G2", 2), council("C11", DISTRICT_1, 1), council("C12", DISTRICT_1, 2)],
  ],
  [
    DISTRICT_2,
    [governor("G1", 1), governor("G2", 2), council("C21", DISTRICT_2, 1), council("C22", DISTRICT_2, 2)],
  ],
]);

/** The canonical race config the use cases derive from the candidate lists. */
export const RACE_CONFIG: RaceConfig = {
  governorCandidateIds: ["G1", "G2"],
  councilCandidateIdsByDistrict: new Map([
    [DISTRICT_1, ["C11", "C12"]],
    [DISTRICT_2, ["C21", "C22"]],
  ]),
};

/** The four scenario ballots (indicator vectors aligned to the candidate order). */
export const BALLOTS: readonly BallotSpec[] = [
  { voteToken: "vt-a", districtCode: DISTRICT_1, governor: [1, 0], council: [0, 1] },
  { voteToken: "vt-b", districtCode: DISTRICT_1, governor: [0, 1], council: [1, 0] },
  { voteToken: "vt-c", districtCode: DISTRICT_2, governor: [1, 0], council: [1, 0] },
  { voteToken: "vt-d", districtCode: DISTRICT_2, governor: [0, 0], council: [0, 0] },
];
