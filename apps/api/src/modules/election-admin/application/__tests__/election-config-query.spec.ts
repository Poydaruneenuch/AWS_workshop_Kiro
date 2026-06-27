/**
 * Unit tests — ElectionConfigQuery (the provided ElectionConfigQueryPort impl).
 * Runs in the `unit` Vitest project (no IO).
 *
 * Covers candidate projection (governor citywide + council per district) and
 * poll-status via the pure PollWindowPolicy (P-EA1 boundary semantics).
 */

import { describe, expect, it } from "vitest";

import { BallotType, PollScheduleState } from "../../domain";
import { ElectionConfigQuery } from "../index";
import { makeActiveElection, makeCandidate, makeSchedule } from "./builders";
import { InMemoryElectionRepository } from "./fakes";

const OPEN_AT = new Date("2026-05-10T01:00:00.000Z");
const CLOSE_AT = new Date("2026-05-10T09:00:00.000Z");

function makeActive(repository: InMemoryElectionRepository): void {
  const election = makeActiveElection("el-1", [
    makeCandidate({ id: "gov-1", ballotType: BallotType.GOVERNOR, number: 1, name: "ผู้ว่าฯ ก" }),
    makeCandidate({ id: "gov-2", ballotType: BallotType.GOVERNOR, number: 2, name: "ผู้ว่าฯ ข" }),
    makeCandidate({ id: "c1", ballotType: BallotType.COUNCIL, districtCode: "BKK-01", number: 1, name: "สก. 1" }),
    makeCandidate({ id: "c2", ballotType: BallotType.COUNCIL, districtCode: "BKK-02", number: 1, name: "สก. 2" }),
  ]);
  repository.seedElection(election);
}

describe("ElectionConfigQuery.getCandidates", () => {
  it("returns citywide GOVERNOR plus COUNCIL candidates for the requested district", async () => {
    const repository = new InMemoryElectionRepository();
    makeActive(repository);
    const query = new ElectionConfigQuery(repository);

    const candidates = await query.getCandidates("BKK-01");

    const ids = candidates.map((c) => c.candidateId).sort();
    expect(ids).toEqual(["c1", "gov-1", "gov-2"]);
  });

  it("returns an empty list when no election is active", async () => {
    const repository = new InMemoryElectionRepository();
    const query = new ElectionConfigQuery(repository);

    expect(await query.getCandidates("BKK-01")).toEqual([]);
  });
});

describe("ElectionConfigQuery.getPollStatus", () => {
  function seedSchedule(repository: InMemoryElectionRepository, state: PollScheduleState): void {
    repository.seedSchedule(makeSchedule({ electionId: "el-1", openAt: OPEN_AT, closeAt: CLOSE_AT, state }));
  }

  it("is open when OPEN and now is within the window (inclusive boundary)", async () => {
    const repository = new InMemoryElectionRepository();
    seedSchedule(repository, PollScheduleState.OPEN);
    const query = new ElectionConfigQuery(repository);

    const atOpen = await query.getPollStatus("el-1", OPEN_AT);
    expect(atOpen).toEqual({ state: PollScheduleState.OPEN, isVotingOpen: true });

    const atClose = await query.getPollStatus("el-1", CLOSE_AT);
    expect(atClose.isVotingOpen).toBe(true);
  });

  it("is closed when OPEN but now is outside the window", async () => {
    const repository = new InMemoryElectionRepository();
    seedSchedule(repository, PollScheduleState.OPEN);
    const query = new ElectionConfigQuery(repository);

    const before = await query.getPollStatus("el-1", new Date("2026-05-10T00:00:00.000Z"));
    expect(before.isVotingOpen).toBe(false);
  });

  it("is closed when PAUSED even within the window", async () => {
    const repository = new InMemoryElectionRepository();
    seedSchedule(repository, PollScheduleState.PAUSED);
    const query = new ElectionConfigQuery(repository);

    const status = await query.getPollStatus("el-1", new Date("2026-05-10T03:00:00.000Z"));
    expect(status).toEqual({ state: PollScheduleState.PAUSED, isVotingOpen: false });
  });

  it("rejects with NOT_FOUND when the election has no schedule", async () => {
    const repository = new InMemoryElectionRepository();
    const query = new ElectionConfigQuery(repository);

    await expect(query.getPollStatus("missing", OPEN_AT)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
