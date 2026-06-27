import { describe, expect, it } from "vitest";

import { PollSchedule } from "../poll-schedule";
import { PollScheduleState } from "../poll-schedule-state";

const OPEN_AT = new Date("2026-06-25T08:00:00.000Z");
const CLOSE_AT = new Date("2026-06-25T17:00:00.000Z");

function scheduled(): PollSchedule {
  return PollSchedule.schedule("ps1", "e1", OPEN_AT, CLOSE_AT).unwrap();
}

describe("PollSchedule — creation", () => {
  it("starts SCHEDULED with the given window", () => {
    const s = scheduled();
    expect(s.state).toBe(PollScheduleState.SCHEDULED);
    expect(s.openAt.getTime()).toBe(OPEN_AT.getTime());
    expect(s.closeAt.getTime()).toBe(CLOSE_AT.getTime());
    expect(s.pausedAt).toBeNull();
  });

  it("rejects openAt >= closeAt and blank ids", () => {
    expect(PollSchedule.schedule("ps1", "e1", CLOSE_AT, OPEN_AT).isErr()).toBe(true);
    expect(PollSchedule.schedule("", "e1", OPEN_AT, CLOSE_AT).isErr()).toBe(true);
    expect(PollSchedule.schedule("ps1", "", OPEN_AT, CLOSE_AT).isErr()).toBe(true);
  });
});

describe("PollSchedule — state machine", () => {
  it("open: SCHEDULED → OPEN and records admin.poll.opened", () => {
    const s = scheduled();
    const now = new Date("2026-06-25T08:00:01.000Z");
    expect(s.open(now).isOk()).toBe(true);
    expect(s.state).toBe(PollScheduleState.OPEN);
    const [ev] = s.pullDomainEvents();
    expect(ev.eventName).toBe("admin.poll.opened");
    expect(ev.occurredAt).toEqual(now);
  });

  it("open rejected unless SCHEDULED", () => {
    const s = scheduled();
    s.open();
    expect(s.open().isErr()).toBe(true);
  });

  it("pause: OPEN → PAUSED records admin.poll.paused, resume returns to OPEN", () => {
    const s = scheduled();
    s.open();
    s.pullDomainEvents();
    const now = new Date("2026-06-25T10:00:00.000Z");
    expect(s.pause(now).isOk()).toBe(true);
    expect(s.state).toBe(PollScheduleState.PAUSED);
    expect(s.pausedAt).toEqual(now);
    const [ev] = s.pullDomainEvents();
    expect(ev.eventName).toBe("admin.poll.paused");

    expect(s.resume().isOk()).toBe(true);
    expect(s.state).toBe(PollScheduleState.OPEN);
    expect(s.pausedAt).toBeNull();
  });

  it("pause only from OPEN; resume only from PAUSED", () => {
    const s = scheduled();
    expect(s.pause().isErr()).toBe(true); // SCHEDULED
    expect(s.resume().isErr()).toBe(true);
  });

  it("close: OPEN → CLOSED and PAUSED → CLOSED, records admin.poll.closed", () => {
    const fromOpen = scheduled();
    fromOpen.open();
    fromOpen.pullDomainEvents();
    expect(fromOpen.close().isOk()).toBe(true);
    expect(fromOpen.state).toBe(PollScheduleState.CLOSED);
    expect(fromOpen.pullDomainEvents()[0].eventName).toBe("admin.poll.closed");

    const fromPaused = scheduled();
    fromPaused.open();
    fromPaused.pause();
    fromPaused.pullDomainEvents();
    expect(fromPaused.close().isOk()).toBe(true);
    expect(fromPaused.state).toBe(PollScheduleState.CLOSED);
  });

  it("close rejected from SCHEDULED or CLOSED", () => {
    const s = scheduled();
    expect(s.close().isErr()).toBe(true); // SCHEDULED
    s.open();
    s.close();
    expect(s.close().isErr()).toBe(true); // already CLOSED
  });
});

describe("PollSchedule — extend (monotonic)", () => {
  it("extends strictly forward and records admin.poll.extended", () => {
    const s = scheduled();
    s.open();
    s.pullDomainEvents();
    const later = new Date(CLOSE_AT.getTime() + 3_600_000);
    const r = s.extend(later);
    expect(r.isOk()).toBe(true);
    expect(r.unwrap().closeAt.getTime()).toBe(later.getTime());
    const [ev] = s.pullDomainEvents();
    expect(ev.eventName).toBe("admin.poll.extended");
  });

  it("rejects newCloseAt == current closeAt (no shrink, no no-op)", () => {
    const s = scheduled();
    expect(s.extend(CLOSE_AT).isErr()).toBe(true);
  });

  it("rejects newCloseAt earlier than current closeAt", () => {
    const s = scheduled();
    expect(s.extend(new Date(CLOSE_AT.getTime() - 1)).isErr()).toBe(true);
  });

  it("rejects extending a CLOSED poll", () => {
    const s = scheduled();
    s.open();
    s.close();
    expect(s.extend(new Date(CLOSE_AT.getTime() + 3_600_000)).isErr()).toBe(true);
  });

  it("allows extend while SCHEDULED or PAUSED", () => {
    const sched = scheduled();
    expect(sched.extend(new Date(CLOSE_AT.getTime() + 1_000)).isOk()).toBe(true);

    const paused = scheduled();
    paused.open();
    paused.pause();
    expect(paused.extend(new Date(CLOSE_AT.getTime() + 1_000)).isOk()).toBe(true);
  });
});

describe("PollSchedule.from — rehydration", () => {
  it("reconstructs from a snapshot", () => {
    const s = PollSchedule.from({ openAt: OPEN_AT, closeAt: CLOSE_AT, state: PollScheduleState.OPEN });
    expect(s.state).toBe(PollScheduleState.OPEN);
    expect(s.openAt.getTime()).toBe(OPEN_AT.getTime());
  });
});
