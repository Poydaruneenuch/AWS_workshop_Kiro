import { describe, expect, it } from "vitest";

import { BallotType } from "../ballot-type";
import { Candidate } from "../candidate";
import { Election } from "../election";
import { ElectionStatus } from "../election-status";
import { ElectionConfiguredEvent } from "../events";
import { CandidateRef } from "../value-objects/candidate-ref";

function governor(id: string, number: number): Candidate {
  const ref = CandidateRef.create({ ballotType: BallotType.GOVERNOR, number }).unwrap();
  return Candidate.create(id, ref, { name: `Gov ${number}` }).unwrap();
}

function council(id: string, district: string, number: number): Candidate {
  const ref = CandidateRef.create({ ballotType: BallotType.COUNCIL, districtCode: district, number }).unwrap();
  return Candidate.create(id, ref, { name: `Council ${district}-${number}` }).unwrap();
}

describe("Election — creation & candidates", () => {
  it("starts in DRAFT", () => {
    const e = Election.create("e1", "เลือกตั้งผู้ว่าฯ กทม. 2569").unwrap();
    expect(e.status).toBe(ElectionStatus.DRAFT);
    expect(e.candidates).toHaveLength(0);
  });

  it("rejects blank id / name", () => {
    expect(Election.create("", "x").isErr()).toBe(true);
    expect(Election.create("e1", "  ").isErr()).toBe(true);
  });

  it("adds candidates while DRAFT", () => {
    const e = Election.create("e1", "x").unwrap();
    expect(e.addCandidate(governor("c1", 1)).isOk()).toBe(true);
    expect(e.addCandidate(council("c2", "BKK-01", 1)).isOk()).toBe(true);
    expect(e.candidates).toHaveLength(2);
  });

  it("enforces unique number within (ballotType, district) scope", () => {
    const e = Election.create("e1", "x").unwrap();
    expect(e.addCandidate(council("c1", "BKK-01", 1)).isOk()).toBe(true);

    // same district + number collides
    expect(e.addCandidate(council("c2", "BKK-01", 1)).isErr()).toBe(true);

    // same number, different district is fine
    expect(e.addCandidate(council("c3", "BKK-02", 1)).isOk()).toBe(true);

    // governor number 1 is a different scope than council number 1
    expect(e.addCandidate(governor("c4", 1)).isOk()).toBe(true);
  });

  it("cannot add candidates once not DRAFT", () => {
    const e = Election.create("e1", "x").unwrap();
    e.addCandidate(governor("c1", 1));
    e.configure();
    expect(e.addCandidate(governor("c2", 2)).isErr()).toBe(true);
  });
});

describe("Election — lifecycle DRAFT→CONFIGURED→ACTIVE→CLOSED", () => {
  it("configure requires at least one GOVERNOR candidate", () => {
    const e = Election.create("e1", "x").unwrap();
    expect(e.configure().isErr()).toBe(true); // no governor yet

    e.addCandidate(governor("c1", 1));
    const r = e.configure();
    expect(r.isOk()).toBe(true);
    expect(e.status).toBe(ElectionStatus.CONFIGURED);
  });

  it("configure records admin.election.configured", () => {
    const e = Election.create("e1", "x").unwrap();
    e.addCandidate(governor("c1", 1));
    e.addCandidate(council("c2", "BKK-01", 1));
    const now = new Date("2026-06-01T00:00:00.000Z");
    e.configure([], now);

    const events = e.pullDomainEvents();
    expect(events).toHaveLength(1);
    const ev = events[0] as ElectionConfiguredEvent;
    expect(ev.eventName).toBe("admin.election.configured");
    expect(ev.aggregateId).toBe("e1");
    expect(ev.occurredAt).toEqual(now);
    expect(ev.payload).toEqual({ candidateCount: 2, councilDistrictCount: 1 });
  });

  it("configure enforces required council district coverage", () => {
    const e = Election.create("e1", "x").unwrap();
    e.addCandidate(governor("c1", 1));
    e.addCandidate(council("c2", "BKK-01", 1));

    expect(e.configure(["BKK-01", "BKK-02"]).isErr()).toBe(true); // BKK-02 missing
    expect(e.status).toBe(ElectionStatus.DRAFT);

    e.addCandidate(council("c3", "BKK-02", 1));
    expect(e.configure(["BKK-01", "BKK-02"]).isOk()).toBe(true);
  });

  it("activate only from CONFIGURED; close only from ACTIVE", () => {
    const e = Election.create("e1", "x").unwrap();
    e.addCandidate(governor("c1", 1));

    expect(e.activate().isErr()).toBe(true); // still DRAFT
    e.configure();
    expect(e.activate().isOk()).toBe(true);
    expect(e.status).toBe(ElectionStatus.ACTIVE);
    expect(e.close().isOk()).toBe(true);
    expect(e.status).toBe(ElectionStatus.CLOSED);
    // terminal
    expect(e.close().isErr()).toBe(true);
    expect(e.activate().isErr()).toBe(true);
  });
});
