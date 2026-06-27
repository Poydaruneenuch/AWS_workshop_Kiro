import { describe, it, expect } from "vitest";

import { TallySession } from "../tally-session";
import {
  TallySessionState,
  canTransitionTallySessionState,
  isTerminalTallySessionState,
  tallySessionStateRank,
} from "../tally-session-state";
import { VotesTalliedEvent } from "../events/votes-tallied.event";
import { ResultsPublishedEvent } from "../events/results-published.event";
import { Threshold } from "../value-objects/threshold";

const CREATED = new Date("2026-06-25T00:00:00.000Z");
const TALLIED = new Date("2026-06-25T18:00:00.000Z");
const PUBLISHED = new Date("2026-06-25T19:00:00.000Z");

function readySession(k = 2, n = 3): TallySession {
  return TallySession.ready({
    id: "ts-1",
    electionId: "election-1",
    threshold: Threshold.create(k, n).unwrap(),
    createdAt: CREATED,
  });
}

describe("TallySessionState machine", () => {
  it("ranks states monotonically and marks PUBLISHED terminal", () => {
    expect(tallySessionStateRank(TallySessionState.READY)).toBe(0);
    expect(tallySessionStateRank(TallySessionState.PUBLISHED)).toBe(3);
    expect(isTerminalTallySessionState(TallySessionState.PUBLISHED)).toBe(true);
    expect(isTerminalTallySessionState(TallySessionState.READY)).toBe(false);
  });

  it("allows only forward edges (no skips, no regressions)", () => {
    expect(canTransitionTallySessionState(TallySessionState.READY, TallySessionState.COLLECTING_SHARES)).toBe(true);
    expect(canTransitionTallySessionState(TallySessionState.READY, TallySessionState.DECRYPTED)).toBe(false);
    expect(canTransitionTallySessionState(TallySessionState.COLLECTING_SHARES, TallySessionState.DECRYPTED)).toBe(true);
    expect(canTransitionTallySessionState(TallySessionState.DECRYPTED, TallySessionState.COLLECTING_SHARES)).toBe(false);
    expect(canTransitionTallySessionState(TallySessionState.PUBLISHED, TallySessionState.PUBLISHED)).toBe(false);
  });
});

describe("TallySession lifecycle", () => {
  it("happy path READY → COLLECTING_SHARES → DECRYPTED → PUBLISHED records events", () => {
    const s = readySession();
    expect(s.state).toBe(TallySessionState.READY);

    expect(s.collectShare().isOk()).toBe(true);
    expect(s.state).toBe(TallySessionState.COLLECTING_SHARES);

    expect(s.markDecrypted({ now: TALLIED, pollClosed: true, partialsCollected: 2 }).isOk()).toBe(true);
    expect(s.state).toBe(TallySessionState.DECRYPTED);
    expect(s.decryptedAt).toEqual(TALLIED);

    expect(s.markPublished(PUBLISHED).isOk()).toBe(true);
    expect(s.state).toBe(TallySessionState.PUBLISHED);
    expect(s.publishedAt).toEqual(PUBLISHED);

    const events = s.pullDomainEvents();
    expect(events).toHaveLength(2);
    expect(events[0]).toBeInstanceOf(VotesTalliedEvent);
    expect(events[1]).toBeInstanceOf(ResultsPublishedEvent);
    expect((events[0] as VotesTalliedEvent).payload).toEqual({
      electionId: "election-1",
      talliedAt: TALLIED.toISOString(),
    });
    expect((events[1] as ResultsPublishedEvent).payload).toEqual({
      electionId: "election-1",
      publishedAt: PUBLISHED.toISOString(),
    });
  });

  it("collectShare is idempotent while COLLECTING_SHARES", () => {
    const s = readySession();
    s.collectShare();
    expect(s.collectShare().isOk()).toBe(true);
    expect(s.state).toBe(TallySessionState.COLLECTING_SHARES);
  });

  it("rejects markDecrypted from READY (must collect shares first)", () => {
    const s = readySession();
    const r = s.markDecrypted({ now: TALLIED, pollClosed: true, partialsCollected: 5 });
    expect(r.isErr()).toBe(true);
    expect(s.state).toBe(TallySessionState.READY);
  });

  it("rejects markPublished before DECRYPTED and never regresses", () => {
    const s = readySession();
    s.collectShare();
    expect(s.markPublished(PUBLISHED).isErr()).toBe(true);
    expect(s.state).toBe(TallySessionState.COLLECTING_SHARES);
  });

  it("rejects any transition out of terminal PUBLISHED", () => {
    const s = readySession();
    s.collectShare();
    s.markDecrypted({ now: TALLIED, pollClosed: true, partialsCollected: 2 });
    s.markPublished(PUBLISHED);
    s.clearDomainEvents();

    expect(s.collectShare().isErr()).toBe(true);
    expect(s.markDecrypted({ now: TALLIED, pollClosed: true, partialsCollected: 2 }).isErr()).toBe(true);
    expect(s.markPublished(PUBLISHED).isErr()).toBe(true);
    expect(s.state).toBe(TallySessionState.PUBLISHED);
  });

  it("rehydrate restores state without recording events", () => {
    const s = TallySession.rehydrate({
      id: "ts-1",
      electionId: "election-1",
      threshold: Threshold.create(2, 3).unwrap(),
      state: TallySessionState.DECRYPTED,
      createdAt: CREATED,
      decryptedAt: TALLIED,
    });
    expect(s.state).toBe(TallySessionState.DECRYPTED);
    expect(s.domainEvents).toHaveLength(0);
    expect(s.markPublished(PUBLISHED).isOk()).toBe(true);
  });
});
