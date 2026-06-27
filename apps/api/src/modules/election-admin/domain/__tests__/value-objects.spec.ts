import { describe, expect, it } from "vitest";

import { BallotType } from "../ballot-type";
import { CandidateRef } from "../value-objects/candidate-ref";
import { SeatCount } from "../value-objects/seat-count";
import { TimeWindow } from "../value-objects/time-window";

describe("TimeWindow", () => {
  const open = new Date("2026-06-25T08:00:00.000Z");
  const close = new Date("2026-06-25T17:00:00.000Z");

  it("creates when openAt < closeAt", () => {
    const r = TimeWindow.create(open, close);
    expect(r.isOk()).toBe(true);
    expect(r.unwrap().openAt.getTime()).toBe(open.getTime());
    expect(r.unwrap().closeAt.getTime()).toBe(close.getTime());
  });

  it("rejects openAt >= closeAt", () => {
    expect(TimeWindow.create(close, open).isErr()).toBe(true);
    expect(TimeWindow.create(open, open).isErr()).toBe(true);
  });

  it("rejects invalid dates", () => {
    expect(TimeWindow.create(new Date("nope"), close).isErr()).toBe(true);
  });

  it("contains() is inclusive of both boundaries", () => {
    const w = TimeWindow.create(open, close).unwrap();
    expect(w.contains(open)).toBe(true);
    expect(w.contains(close)).toBe(true);
    expect(w.contains(new Date(open.getTime() - 1))).toBe(false);
    expect(w.contains(new Date(close.getTime() + 1))).toBe(false);
  });

  it("withCloseAt() returns a new window keeping openAt", () => {
    const w = TimeWindow.create(open, close).unwrap();
    const later = new Date(close.getTime() + 3_600_000);
    const extended = w.withCloseAt(later).unwrap();
    expect(extended.openAt.getTime()).toBe(open.getTime());
    expect(extended.closeAt.getTime()).toBe(later.getTime());
    // original unchanged (immutable)
    expect(w.closeAt.getTime()).toBe(close.getTime());
  });

  it("withCloseAt() rejects a close that breaks the invariant", () => {
    const w = TimeWindow.create(open, close).unwrap();
    expect(w.withCloseAt(new Date(open.getTime() - 1)).isErr()).toBe(true);
  });
});

describe("SeatCount", () => {
  it("single() is one seat", () => {
    expect(SeatCount.single().value).toBe(1);
  });

  it("creates positive integers", () => {
    expect(SeatCount.create(3).unwrap().value).toBe(3);
  });

  it("rejects zero, negatives and non-integers", () => {
    expect(SeatCount.create(0).isErr()).toBe(true);
    expect(SeatCount.create(-1).isErr()).toBe(true);
    expect(SeatCount.create(1.5).isErr()).toBe(true);
  });
});

describe("CandidateRef", () => {
  it("GOVERNOR must not have a districtCode", () => {
    const ok = CandidateRef.create({ ballotType: BallotType.GOVERNOR, number: 1 });
    expect(ok.isOk()).toBe(true);
    expect(ok.unwrap().districtCode).toBeNull();

    const bad = CandidateRef.create({ ballotType: BallotType.GOVERNOR, districtCode: "BKK-01", number: 1 });
    expect(bad.isErr()).toBe(true);
  });

  it("COUNCIL requires a non-empty districtCode", () => {
    const ok = CandidateRef.create({ ballotType: BallotType.COUNCIL, districtCode: "BKK-01", number: 2 });
    expect(ok.isOk()).toBe(true);
    expect(ok.unwrap().districtCode).toBe("BKK-01");

    expect(CandidateRef.create({ ballotType: BallotType.COUNCIL, number: 2 }).isErr()).toBe(true);
    expect(CandidateRef.create({ ballotType: BallotType.COUNCIL, districtCode: "  ", number: 2 }).isErr()).toBe(true);
  });

  it("rejects non-positive / non-integer numbers", () => {
    expect(CandidateRef.create({ ballotType: BallotType.GOVERNOR, number: 0 }).isErr()).toBe(true);
    expect(CandidateRef.create({ ballotType: BallotType.GOVERNOR, number: 1.5 }).isErr()).toBe(true);
  });

  it("scopeKey distinguishes ballotType + district", () => {
    const gov = CandidateRef.create({ ballotType: BallotType.GOVERNOR, number: 1 }).unwrap();
    const c1 = CandidateRef.create({ ballotType: BallotType.COUNCIL, districtCode: "BKK-01", number: 1 }).unwrap();
    const c2 = CandidateRef.create({ ballotType: BallotType.COUNCIL, districtCode: "BKK-02", number: 1 }).unwrap();
    expect(gov.scopeKey()).not.toBe(c1.scopeKey());
    expect(c1.scopeKey()).not.toBe(c2.scopeKey());
  });
});
