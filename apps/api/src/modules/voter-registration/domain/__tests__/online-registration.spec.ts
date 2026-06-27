import { describe, it, expect } from "vitest";

import { RegistrationClosedError } from "../errors";
import { VoterRegisteredOnlineEvent } from "../events/voter-registered-online.event";
import { OnlineRegistration } from "../online-registration";
import { RegistrationStatus } from "../registration-status";
import { DistrictCode } from "../value-objects/district-code";
import { RegistrationWindow } from "../value-objects/registration-window";

const district = DistrictCode.create("BKK-05").unwrap();
const window = RegistrationWindow.create(
  new Date("2026-05-01T00:00:00.000Z"),
  new Date("2026-05-10T00:00:00.000Z"),
).unwrap();

const baseInput = {
  id: "reg-1",
  voterId: "voter-1",
  electionId: "election-1",
  districtCode: district,
  window,
  confirmationRef: "CONF-ABC",
};

describe("OnlineRegistration.register", () => {
  it("creates a REGISTERED aggregate inside the window", () => {
    const now = new Date("2026-05-05T12:00:00.000Z");
    const result = OnlineRegistration.register({ ...baseInput, now });
    expect(result.isOk()).toBe(true);

    const reg = result.unwrap();
    expect(reg.id).toBe("reg-1");
    expect(reg.status).toBe(RegistrationStatus.REGISTERED);
    expect(reg.voterId).toBe("voter-1");
    expect(reg.electionId).toBe("election-1");
    expect(reg.districtCode.value).toBe("BKK-05");
    expect(reg.confirmationRef).toBe("CONF-ABC");
    expect(reg.registeredAt.getTime()).toBe(now.getTime());
  });

  it("records registration.voter.registered-online", () => {
    const now = new Date("2026-05-05T12:00:00.000Z");
    const reg = OnlineRegistration.register({ ...baseInput, now }).unwrap();
    const events = reg.pullDomainEvents();
    expect(events).toHaveLength(1);
    const event = events[0] as VoterRegisteredOnlineEvent;
    expect(event).toBeInstanceOf(VoterRegisteredOnlineEvent);
    expect(event.eventName).toBe("registration.voter.registered-online");
    expect(event.aggregateId).toBe("reg-1");
    expect(event.payload).toMatchObject({
      voterId: "voter-1",
      electionId: "election-1",
      districtCode: "BKK-05",
      confirmationRef: "CONF-ABC",
    });
  });

  it("fails with RegistrationClosedError before the window opens", () => {
    const result = OnlineRegistration.register({ ...baseInput, now: new Date("2026-04-30T23:59:59.999Z") });
    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr()).toBeInstanceOf(RegistrationClosedError);
  });

  it("fails with RegistrationClosedError at/after closesAt (exclusive)", () => {
    const result = OnlineRegistration.register({ ...baseInput, now: new Date("2026-05-10T00:00:00.000Z") });
    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr()).toBeInstanceOf(RegistrationClosedError);
  });

  it("succeeds exactly at opensAt (inclusive)", () => {
    const result = OnlineRegistration.register({ ...baseInput, now: new Date("2026-05-01T00:00:00.000Z") });
    expect(result.isOk()).toBe(true);
  });
});

describe("OnlineRegistration.rehydrate", () => {
  it("restores persisted state without recording events", () => {
    const reg = OnlineRegistration.rehydrate({
      id: "reg-9",
      voterId: "voter-9",
      electionId: "election-9",
      status: RegistrationStatus.REGISTERED,
      districtCode: district,
      confirmationRef: "CONF-9",
      registeredAt: new Date("2026-05-03T00:00:00.000Z"),
    });
    expect(reg.status).toBe(RegistrationStatus.REGISTERED);
    expect(reg.pullDomainEvents()).toHaveLength(0);
  });
});
