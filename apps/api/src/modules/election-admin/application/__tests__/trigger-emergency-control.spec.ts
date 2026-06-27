/**
 * Unit tests — TriggerEmergencyControl use case (PAUSE / RESUME / EXTEND). Runs
 * in the `unit` Vitest project (no IO).
 */

import { describe, expect, it } from "vitest";

import { PollScheduleState } from "../../domain";
import { TriggerEmergencyControl } from "../index";
import { makeSchedule } from "./builders";
import {
  FakeClock,
  InMemoryElectionRepository,
  RecordingAuditWriter,
  RecordingEventBus,
  RecordingPollScheduler,
} from "./fakes";

const OPEN_AT = new Date("2026-05-10T01:00:00.000Z");
const CLOSE_AT = new Date("2026-05-10T09:00:00.000Z");

function makeHarness() {
  const repository = new InMemoryElectionRepository();
  const scheduler = new RecordingPollScheduler();
  const eventBus = new RecordingEventBus();
  const auditWriter = new RecordingAuditWriter();
  const clock = new FakeClock("2026-05-10T03:00:00.000Z");
  const useCase = new TriggerEmergencyControl({ repository, scheduler, eventBus, auditWriter, clock });
  return { useCase, repository, scheduler, eventBus, auditWriter, clock };
}

function seed(h: ReturnType<typeof makeHarness>, state: PollScheduleState, pausedAt?: Date): void {
  h.repository.seedSchedule(
    makeSchedule({
      electionId: "el-1",
      openAt: OPEN_AT,
      closeAt: CLOSE_AT,
      state,
      ...(pausedAt === undefined ? {} : { pausedAt }),
    }),
  );
}

describe("TriggerEmergencyControl", () => {
  it("PAUSE: OPEN → PAUSED and publishes admin.poll.paused", async () => {
    const h = makeHarness();
    seed(h, PollScheduleState.OPEN);

    const result = await h.useCase.execute({ electionId: "el-1", action: "PAUSE" });

    expect(result.unwrap().state).toBe(PollScheduleState.PAUSED);
    expect(h.eventBus.names()).toEqual(["admin.poll.paused"]);
    expect(h.auditWriter.actions()).toContain("EmergencyPAUSE");
  });

  it("RESUME: PAUSED → OPEN and publishes admin.poll.opened", async () => {
    const h = makeHarness();
    seed(h, PollScheduleState.PAUSED, new Date("2026-05-10T02:00:00.000Z"));

    const result = await h.useCase.execute({ electionId: "el-1", action: "RESUME" });

    expect(result.unwrap().state).toBe(PollScheduleState.OPEN);
    expect(h.eventBus.names()).toEqual(["admin.poll.opened"]);
    expect(h.auditWriter.actions()).toContain("EmergencyRESUME");
  });

  it("EXTEND: moves closeAt forward, reschedules close, and publishes admin.poll.extended", async () => {
    const h = makeHarness();
    seed(h, PollScheduleState.OPEN);
    const newCloseAt = new Date("2026-05-10T11:00:00.000Z");

    const result = await h.useCase.execute({ electionId: "el-1", action: "EXTEND", newCloseAt });

    const outcome = result.unwrap();
    expect(outcome.state).toBe(PollScheduleState.OPEN);
    expect(outcome.closeAt).toBe(newCloseAt.toISOString());
    expect(h.eventBus.names()).toEqual(["admin.poll.extended"]);
    expect(h.scheduler.closes).toEqual([{ electionId: "el-1", closeAt: newCloseAt.toISOString() }]);
    expect(h.auditWriter.actions()).toContain("EmergencyEXTEND");
  });

  it("EXTEND without newCloseAt is a validation error", async () => {
    const h = makeHarness();
    seed(h, PollScheduleState.OPEN);

    const result = await h.useCase.execute({ electionId: "el-1", action: "EXTEND" });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("VALIDATION_ERROR");
  });

  it("EXTEND to an earlier instant is rejected (monotonic — P-EA2)", async () => {
    const h = makeHarness();
    seed(h, PollScheduleState.OPEN);
    const earlier = new Date("2026-05-10T08:00:00.000Z");

    const result = await h.useCase.execute({ electionId: "el-1", action: "EXTEND", newCloseAt: earlier });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("VALIDATION_ERROR");
    expect(h.eventBus.published).toEqual([]);
    expect(h.scheduler.closes).toEqual([]);
  });

  it("PAUSE on a SCHEDULED poll is an invalid transition", async () => {
    const h = makeHarness();
    seed(h, PollScheduleState.SCHEDULED);

    const result = await h.useCase.execute({ electionId: "el-1", action: "PAUSE" });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("CONFLICT");
  });

  it("returns NOT_FOUND when no schedule exists", async () => {
    const h = makeHarness();

    const result = await h.useCase.execute({ electionId: "missing", action: "PAUSE" });

    expect(result.unwrapErr().code).toBe("NOT_FOUND");
  });
});
