import { describe, it, expect } from "vitest";

import { isValidEventName } from "../../../../core/domain";
import { VotesTalliedEvent } from "../events/votes-tallied.event";
import { ResultsPublishedEvent } from "../events/results-published.event";

/**
 * Guards that the counting-results domain event names conform to the foundation
 * DOMAIN_EVENT_NAME_PATTERN (`[domain].[entity].[action]`, lower-kebab), and
 * that payloads carry only `{ electionId, … }` — no identity / no totals.
 */
describe("counting-results domain event names", () => {
  it("counting.votes.tallied is a valid event name", () => {
    expect(VotesTalliedEvent.NAME).toBe("counting.votes.tallied");
    expect(isValidEventName(VotesTalliedEvent.NAME)).toBe(true);
  });

  it("counting.results.published is a valid event name", () => {
    expect(ResultsPublishedEvent.NAME).toBe("counting.results.published");
    expect(isValidEventName(ResultsPublishedEvent.NAME)).toBe(true);
  });

  it("votes.tallied payload carries only { electionId, talliedAt }", () => {
    const at = new Date("2026-06-25T18:00:00.000Z");
    const e = new VotesTalliedEvent("election-1", at);
    expect(e.aggregateId).toBe("election-1");
    expect(e.electionId).toBe("election-1");
    expect(e.payload).toEqual({ electionId: "election-1", talliedAt: at.toISOString() });
  });

  it("results.published payload carries only { electionId, publishedAt }", () => {
    const at = new Date("2026-06-25T19:00:00.000Z");
    const e = new ResultsPublishedEvent("election-1", at);
    expect(e.aggregateId).toBe("election-1");
    expect(e.electionId).toBe("election-1");
    expect(e.payload).toEqual({ electionId: "election-1", publishedAt: at.toISOString() });
  });
});
