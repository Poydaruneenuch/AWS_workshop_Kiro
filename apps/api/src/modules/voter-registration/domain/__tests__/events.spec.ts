import { describe, it, expect } from "vitest";

import { isValidEventName } from "../../../../core/domain";
import { VoteCastRecordedEvent } from "../events/vote-cast-recorded.event";
import { VoterRegisteredOnlineEvent } from "../events/voter-registered-online.event";

/**
 * Guards that the domain event names conform to the foundation
 * DOMAIN_EVENT_NAME_PATTERN (`[domain].[entity].[action]`, lower-kebab). The
 * EventBus rejects any non-conforming name at publish time, so this prevents a
 * regression to the underscore form used in the design prose.
 */
describe("voter-registration domain event names", () => {
  it("registration.voter.registered-online is a valid event name", () => {
    expect(VoterRegisteredOnlineEvent.NAME).toBe("registration.voter.registered-online");
    expect(isValidEventName(VoterRegisteredOnlineEvent.NAME)).toBe(true);
  });

  it("registration.vote.cast-recorded is a valid event name", () => {
    expect(VoteCastRecordedEvent.NAME).toBe("registration.vote.cast-recorded");
    expect(isValidEventName(VoteCastRecordedEvent.NAME)).toBe(true);
  });
});
