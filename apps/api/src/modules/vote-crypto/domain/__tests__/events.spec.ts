import { describe, it, expect } from "vitest";

import { isValidEventName } from "../../../../core/domain";
import { CryptoVoteSubmittedEvent } from "../events/crypto-vote-submitted.event";

/**
 * Guards the domain event name conforms to the foundation
 * DOMAIN_EVENT_NAME_PATTERN (`[domain].[entity].[action]`, lower-kebab) and that
 * the payload carries ONLY { voteToken, occurredAt } — no identity / content
 * (US-012.1 / P-VC1, foundation integration.md).
 */
describe("crypto.vote.submitted event", () => {
  it("crypto.vote.submitted is a valid event name", () => {
    expect(CryptoVoteSubmittedEvent.NAME).toBe("crypto.vote.submitted");
    expect(isValidEventName(CryptoVoteSubmittedEvent.NAME)).toBe(true);
  });

  it("payload carries exactly voteToken + occurredAt (no identity / content)", () => {
    const e = new CryptoVoteSubmittedEvent("vt-abc", new Date("2026-06-25T09:00:00.000Z"));
    expect(e.payload).toEqual({ voteToken: "vt-abc", occurredAt: "2026-06-25T09:00:00.000Z" });
    expect(Object.keys(e.payload).sort()).toEqual(["occurredAt", "voteToken"]);
    expect(e.aggregateId).toBe("vt-abc");
    expect(e.voteToken).toBe("vt-abc");
  });
});
