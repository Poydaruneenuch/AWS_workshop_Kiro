import { describe, it, expect } from "vitest";

import { InvalidVoteCastTransitionError } from "../errors";
import { VoteCastRecordedEvent } from "../events/vote-cast-recorded.event";
import { VoteCastState } from "../vote-cast-state";
import { VoteCastStatus } from "../vote-cast-status";
import { VoteChannel } from "../vote-channel";

const baseInput = {
  id: "vc-1",
  voterId: "voter-1",
  electionId: "election-1",
  channel: VoteChannel.ONLINE,
  recordedAt: new Date("2026-05-01T10:00:00.000Z"),
};

describe("VoteCastStatus — recording", () => {
  it("recordConfirmed starts CONFIRMED and counts as a recorded cast", () => {
    const status = VoteCastStatus.recordConfirmed(baseInput);
    expect(status.state).toBe(VoteCastState.CONFIRMED);
    expect(status.isRecordedCast()).toBe(true);
    expect(status.isPending()).toBe(false);
    expect(status.isTerminal()).toBe(true);
    expect(status.reconciledAt).toBeNull();
  });

  it("recordPending starts PENDING_RECONCILIATION and does not yet count", () => {
    const status = VoteCastStatus.recordPending(baseInput);
    expect(status.state).toBe(VoteCastState.PENDING_RECONCILIATION);
    expect(status.isRecordedCast()).toBe(false);
    expect(status.isPending()).toBe(true);
    expect(status.isTerminal()).toBe(false);
  });

  it("emits registration.vote.cast-recorded on record", () => {
    const status = VoteCastStatus.recordConfirmed({ ...baseInput, voteToken: "tok-1" });
    const events = status.pullDomainEvents();
    expect(events).toHaveLength(1);
    const event = events[0] as VoteCastRecordedEvent;
    expect(event).toBeInstanceOf(VoteCastRecordedEvent);
    expect(event.eventName).toBe("registration.vote.cast-recorded");
    expect(event.aggregateId).toBe("vc-1");
    expect(event.payload).toMatchObject({
      voterId: "voter-1",
      electionId: "election-1",
      channel: VoteChannel.ONLINE,
      state: VoteCastState.CONFIRMED,
      voteToken: "tok-1",
    });
  });

  it("defaults voteToken to null when absent", () => {
    const status = VoteCastStatus.recordPending(baseInput);
    expect(status.voteToken).toBeNull();
  });
});

describe("VoteCastStatus — state machine transitions", () => {
  const now = new Date("2026-05-01T12:00:00.000Z");

  it("PENDING → RECONCILED via reconcileConfirmed (valid, counts)", () => {
    const status = VoteCastStatus.recordPending(baseInput);
    const result = status.reconcileConfirmed(now);
    expect(result.isOk()).toBe(true);
    expect(status.state).toBe(VoteCastState.RECONCILED);
    expect(status.isRecordedCast()).toBe(true);
    expect(status.reconciledAt?.getTime()).toBe(now.getTime());
  });

  it("PENDING → DUPLICATE_DETECTED via markDuplicate (does not count)", () => {
    const status = VoteCastStatus.recordPending(baseInput);
    const result = status.markDuplicate(now);
    expect(result.isOk()).toBe(true);
    expect(status.state).toBe(VoteCastState.DUPLICATE_DETECTED);
    expect(status.isRecordedCast()).toBe(false);
    expect(status.isTerminal()).toBe(true);
  });

  it("PENDING → CONFIRMED via confirm", () => {
    const status = VoteCastStatus.recordPending(baseInput);
    expect(status.confirm(now).isOk()).toBe(true);
    expect(status.state).toBe(VoteCastState.CONFIRMED);
  });

  it("rejects transitions out of a terminal state", () => {
    const status = VoteCastStatus.recordConfirmed(baseInput);
    const result = status.reconcileConfirmed(now);
    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr()).toBeInstanceOf(InvalidVoteCastTransitionError);
    // state unchanged
    expect(status.state).toBe(VoteCastState.CONFIRMED);
  });

  it("rejects double reconciliation (idempotency is the caller's job, not a regression)", () => {
    const status = VoteCastStatus.recordPending(baseInput);
    expect(status.reconcileConfirmed(now).isOk()).toBe(true);
    expect(status.markDuplicate(now).isErr()).toBe(true);
    expect(status.state).toBe(VoteCastState.RECONCILED);
  });
});

describe("VoteCastStatus — rehydrate", () => {
  it("restores persisted state without recording events", () => {
    const status = VoteCastStatus.rehydrate({
      ...baseInput,
      state: VoteCastState.RECONCILED,
      voteToken: "tok-9",
      reconciledAt: new Date("2026-05-02T00:00:00.000Z"),
    });
    expect(status.state).toBe(VoteCastState.RECONCILED);
    expect(status.voteToken).toBe("tok-9");
    expect(status.reconciledAt).not.toBeNull();
    expect(status.pullDomainEvents()).toHaveLength(0);
  });
});
