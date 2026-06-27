/**
 * Unit tests — ConfigurePollSchedule use case. Runs in the `unit` Vitest project
 * (no IO). Uses in-memory port fakes.
 */

import { describe, expect, it } from "vitest";

import { Election, PollScheduleState } from "../../domain";
import { ConfigurePollSchedule } from "../index";
import {
  FakeClock,
  InMemoryElectionRepository,
  RecordingAuditWriter,
  RecordingPollScheduler,
} from "./fakes";

const OPEN_AT = new Date("2026-05-10T01:00:00.000Z");
const CLOSE_AT = new Date("2026-05-10T09:00:00.000Z");

function makeHarness() {
  const repository = new InMemoryElectionRepository();
  const scheduler = new RecordingPollScheduler();
  const auditWriter = new RecordingAuditWriter();
  const clock = new FakeClock();
  const useCase = new ConfigurePollSchedule({ repository, scheduler, auditWriter, clock });
  return { useCase, repository, scheduler, auditWriter, clock };
}

describe("ConfigurePollSchedule", () => {
  it("creates a SCHEDULED schedule, persists it, and programs open/close triggers", async () => {
    const h = makeHarness();
    h.repository.seedElection(Election.create("el-1", "Election").unwrap());

    const result = await h.useCase.execute({
      electionId: "el-1",
      scheduleId: "sch-1",
      openAt: OPEN_AT,
      closeAt: CLOSE_AT,
    });

    expect(result.isOk()).toBe(true);
    expect(result.unwrap()).toEqual({ scheduleId: "sch-1", state: PollScheduleState.SCHEDULED });

    const stored = await h.repository.loadPollScheduleByElection("el-1");
    expect(stored?.state).toBe(PollScheduleState.SCHEDULED);

    expect(h.scheduler.opens).toEqual([{ electionId: "el-1", openAt: OPEN_AT.toISOString() }]);
    expect(h.scheduler.closes).toEqual([{ electionId: "el-1", closeAt: CLOSE_AT.toISOString() }]);
    expect(h.auditWriter.actions()).toContain("PollScheduleConfigured");
  });

  it("returns NOT_FOUND when the election does not exist", async () => {
    const h = makeHarness();

    const result = await h.useCase.execute({ electionId: "missing", openAt: OPEN_AT, closeAt: CLOSE_AT });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("NOT_FOUND");
    expect(h.scheduler.opens).toEqual([]);
  });

  it("rejects a window whose openAt is not before closeAt", async () => {
    const h = makeHarness();
    h.repository.seedElection(Election.create("el-1", "Election").unwrap());

    const result = await h.useCase.execute({ electionId: "el-1", openAt: CLOSE_AT, closeAt: OPEN_AT });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("VALIDATION_ERROR");
    expect(h.scheduler.closes).toEqual([]);
  });
});
