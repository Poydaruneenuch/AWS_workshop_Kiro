/**
 * Contract test — {@link ElectionAdminConfigQueryBinding}.
 *
 * Verifies the binding derives counting-results' `isClosed` correctly (true ONLY
 * once the poll is CLOSED — terminal — and false BEFORE it opens, which is the
 * subtle distinction from `!isVotingOpen`), passes `isVotingOpen` through, and
 * projects election-admin's richer candidate view down to counting-results'
 * tally view (mapping the BallotType enum to the local union). Uses a framework-
 * free fake of election-admin's provided port. Runs in the `unit` project.
 */
import { describe, expect, it } from "vitest";

import { BallotType, PollScheduleState } from "../../../election-admin/domain";
import type {
  CandidateView as EaCandidateView,
  ElectionConfigQueryPort as EaElectionConfigQueryPort,
  PollStatusView as EaPollStatusView,
} from "../../../election-admin/application";
import { ElectionAdminConfigQueryBinding } from "./election-admin-config-query.binding";

/** Configurable fake of election-admin's provided ElectionConfigQueryPort. */
class FakeElectionAdminConfigQuery implements EaElectionConfigQueryPort {
  constructor(
    private status: EaPollStatusView,
    private readonly candidates: readonly EaCandidateView[] = [],
  ) {}

  setStatus(status: EaPollStatusView): void {
    this.status = status;
  }

  async getPollStatus(_electionId: string, _now: Date): Promise<EaPollStatusView> {
    return this.status;
  }

  async getCandidates(districtCode: string): Promise<readonly EaCandidateView[]> {
    return this.candidates.filter(
      (c) => c.districtCode === null || c.districtCode === districtCode,
    );
  }
}

const NOW = new Date("2026-06-25T18:00:00.000Z");

describe("ElectionAdminConfigQueryBinding", () => {
  it("derives isClosed=true only when the poll state is CLOSED", async () => {
    const binding = new ElectionAdminConfigQueryBinding(
      new FakeElectionAdminConfigQuery({ state: PollScheduleState.CLOSED, isVotingOpen: false }),
    );

    expect(await binding.getPollStatus("election-1", NOW)).toEqual({
      isVotingOpen: false,
      isClosed: true,
    });
  });

  it("derives isClosed=false BEFORE the poll opens (SCHEDULED ≠ closed)", async () => {
    const binding = new ElectionAdminConfigQueryBinding(
      new FakeElectionAdminConfigQuery({ state: PollScheduleState.SCHEDULED, isVotingOpen: false }),
    );

    expect(await binding.getPollStatus("election-1", NOW)).toEqual({
      isVotingOpen: false,
      isClosed: false,
    });
  });

  it("passes isVotingOpen through while OPEN (and not closed)", async () => {
    const binding = new ElectionAdminConfigQueryBinding(
      new FakeElectionAdminConfigQuery({ state: PollScheduleState.OPEN, isVotingOpen: true }),
    );

    expect(await binding.getPollStatus("election-1", NOW)).toEqual({
      isVotingOpen: true,
      isClosed: false,
    });
  });

  it("projects candidates into counting-results' tally view (BallotType mapped)", async () => {
    const governor: EaCandidateView = {
      candidateId: "gov-1",
      ballotType: BallotType.GOVERNOR,
      districtCode: null,
      number: 1,
      name: "ผู้ว่าฯ 1",
      party: "พรรค 1",
      photoUrl: "https://example/1.png",
    };
    const council: EaCandidateView = {
      candidateId: "cou-1",
      ballotType: BallotType.COUNCIL,
      districtCode: "BKK-01",
      number: 2,
      name: "สก. 2",
      party: null,
      photoUrl: null,
    };
    const binding = new ElectionAdminConfigQueryBinding(
      new FakeElectionAdminConfigQuery(
        { state: PollScheduleState.OPEN, isVotingOpen: true },
        [governor, council],
      ),
    );

    const candidates = await binding.getCandidates("BKK-01");

    expect(candidates).toEqual([
      { candidateId: "gov-1", ballotType: "GOVERNOR", districtCode: null, number: 1, name: "ผู้ว่าฯ 1" },
      { candidateId: "cou-1", ballotType: "COUNCIL", districtCode: "BKK-01", number: 2, name: "สก. 2" },
    ]);
    // The party / photoUrl enrichment is intentionally dropped (tally view).
    expect(Object.keys(candidates[0]!).sort()).toEqual([
      "ballotType",
      "candidateId",
      "districtCode",
      "name",
      "number",
    ]);
  });
});
