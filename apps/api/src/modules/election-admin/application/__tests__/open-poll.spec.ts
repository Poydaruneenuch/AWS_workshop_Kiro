/**
 * Unit tests — OpenPoll use case. Runs in the `unit` Vitest project (no IO).
 */

import { describe, expect, it } from "vitest";

import { PollScheduleState } from "../../domain";
import { OpenPoll } from "../index";
import { makeSchedule } from "./builders";
import {
  FakeClock,
  InMemoryElectionRepository,
  RecordingAuditWriter,
  RecordingEventBus,
} from "./fakes";

const OPEN_AT = new Date("2026-05-10T01:00:00.000Z");
const CLOSE_AT = new Date("2026-05-10T09:00:00.000Z");

function makeHarness() {
  const repository = new InMemoryElectionRepository();
  const eventBus = new RecordingEventBus();
  const auditWriter = new RecordingAuditWriter();
  const clock = new FakeClock();
  const useCase = new OpenPoll({ repository, eventBus, auditWriter, clock });
  return { useCase, repository, eventBus, auditWriter, clock };
}

describe("OpenPoll", () => {
  it("opens a SCHEDULED poll, publishes admin.poll.opened, and audits", async () => {
    const h = makeHarness();
    h.repository.seedSchedule(
      makeSchedule({ electionId: "el-1", openAt: OPEN_AT, closeAt: CLOSE_AT, state: PollScheduleState.SCHEDULED }),
    );

    const result = await h.useCase.execute({ electionId: "el-1" });

    expect(result.unwrap()).toEqual({ electionId: "el-1", state: PollScheduleState.OPEN });
    expect((await h.repository.loadPollScheduleByElection("el-1"))?.state).toBe(PollScheduleState.OPEN);
    expect(h.eventBus.names()).toEqual(["admin.poll.opened"]);
    expect(h.auditWriter.actions()).toContain("PollOpened");
  });

  it("returns NOT_FOUND when no schedule exists", async () => {
    const h = makeHarness();

    const result = await h.useCase.execute({ electionId: "missing" });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("NOT_FOUND");
  });

  it("rejects opening an already CLOSED poll and publishes nothing", async () => {
    const h = makeHarness();
    h.repository.seedSchedule(
      makeSchedule({ electionId: "el-1", openAt: OPEN_AT, closeAt: CLOSE_AT, state: PollScheduleState.CLOSED }),
    );

    const result = await h.useCase.execute({ electionId: "el-1" });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("CONFLICT");
    expect(h.eventBus.published).toEqual([]);
  });
});
