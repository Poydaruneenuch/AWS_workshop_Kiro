/**
 * Unit tests — ClosePoll use case. Runs in the `unit` Vitest project (no IO).
 */

import { describe, expect, it } from "vitest";

import { PollScheduleState } from "../../domain";
import { ClosePoll } from "../index";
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
  const useCase = new ClosePoll({ repository, eventBus, auditWriter, clock });
  return { useCase, repository, eventBus, auditWriter, clock };
}

describe("ClosePoll", () => {
  it("closes an OPEN poll, publishes admin.poll.closed, and audits", async () => {
    const h = makeHarness();
    h.repository.seedSchedule(
      makeSchedule({ electionId: "el-1", openAt: OPEN_AT, closeAt: CLOSE_AT, state: PollScheduleState.OPEN }),
    );

    const result = await h.useCase.execute({ electionId: "el-1" });

    expect(result.unwrap()).toEqual({ electionId: "el-1", state: PollScheduleState.CLOSED });
    expect(h.eventBus.names()).toEqual(["admin.poll.closed"]);
    expect(h.auditWriter.actions()).toContain("PollClosed");
  });

  it("closes a PAUSED poll (emergency stop path)", async () => {
    const h = makeHarness();
    h.repository.seedSchedule(
      makeSchedule({
        electionId: "el-1",
        openAt: OPEN_AT,
        closeAt: CLOSE_AT,
        state: PollScheduleState.PAUSED,
        pausedAt: new Date("2026-05-10T03:00:00.000Z"),
      }),
    );

    const result = await h.useCase.execute({ electionId: "el-1" });

    expect(result.unwrap().state).toBe(PollScheduleState.CLOSED);
  });

  it("returns NOT_FOUND when no schedule exists", async () => {
    const h = makeHarness();

    const result = await h.useCase.execute({ electionId: "missing" });

    expect(result.unwrapErr().code).toBe("NOT_FOUND");
  });
});
