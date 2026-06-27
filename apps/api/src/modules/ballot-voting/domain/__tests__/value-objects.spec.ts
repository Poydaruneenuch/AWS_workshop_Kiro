import { describe, it, expect } from "vitest";

import { BallotKind, ALL_BALLOT_KINDS, isBallotKind } from "../ballot-kind";
import { BallotSelectionRules } from "../ballot-selection-rules";
import { CandidateRef } from "../value-objects/candidate-ref";
import { NoVoteOption } from "../value-objects/no-vote-option";
import { TrackingIdentifier } from "../value-objects/tracking-identifier";

describe("BallotKind", () => {
  it("enumerates GOVERNOR and COUNCIL", () => {
    expect(ALL_BALLOT_KINDS).toEqual([BallotKind.GOVERNOR, BallotKind.COUNCIL]);
  });

  it("isBallotKind guards known values", () => {
    expect(isBallotKind("GOVERNOR")).toBe(true);
    expect(isBallotKind("COUNCIL")).toBe(true);
    expect(isBallotKind("MAYOR")).toBe(false);
    expect(isBallotKind(1)).toBe(false);
  });
});

describe("CandidateRef", () => {
  it("accepts a non-empty id and exposes it (trimmed)", () => {
    const r = CandidateRef.create("  cand-7  ");
    expect(r.isOk()).toBe(true);
    expect(r.unwrap().candidateId).toBe("cand-7");
    expect(r.unwrap().toString()).toBe("cand-7");
  });

  it("rejects empty / whitespace ids", () => {
    expect(CandidateRef.create("").isErr()).toBe(true);
    expect(CandidateRef.create("   ").isErr()).toBe(true);
  });

  it("compares structurally", () => {
    expect(CandidateRef.create("c1").unwrap().equals(CandidateRef.create("c1").unwrap())).toBe(true);
    expect(CandidateRef.create("c1").unwrap().equals(CandidateRef.create("c2").unwrap())).toBe(false);
  });
});

describe("NoVoteOption", () => {
  it("carries the ballot kind it applies to", () => {
    expect(NoVoteOption.governor().ballotKind).toBe(BallotKind.GOVERNOR);
    expect(NoVoteOption.council().ballotKind).toBe(BallotKind.COUNCIL);
    expect(NoVoteOption.for(BallotKind.COUNCIL).ballotKind).toBe(BallotKind.COUNCIL);
  });

  it("compares structurally by ballot kind", () => {
    expect(NoVoteOption.governor().equals(NoVoteOption.for(BallotKind.GOVERNOR))).toBe(true);
    expect(NoVoteOption.governor().equals(NoVoteOption.council())).toBe(false);
  });
});

describe("TrackingIdentifier", () => {
  it("generates an opaque, non-empty, random value", () => {
    const a = TrackingIdentifier.generate();
    const b = TrackingIdentifier.generate();
    expect(a.value).toMatch(/^[0-9a-f]{32}$/);
    expect(a.value).not.toBe(b.value); // random → practically never collides
  });

  it("rebuilds from a persisted string and rejects empty", () => {
    expect(TrackingIdentifier.create("track-123").unwrap().value).toBe("track-123");
    expect(TrackingIdentifier.create("").isErr()).toBe(true);
    expect(TrackingIdentifier.create("   ").isErr()).toBe(true);
  });
});

describe("BallotSelectionRules (examples)", () => {
  const cand = (n: number): CandidateRef => CandidateRef.create(`cand-${n}`).unwrap();

  it("accepts a single GOVERNOR pick and seatCount COUNCIL picks", () => {
    const r = BallotSelectionRules.validate(
      { governorPicks: [cand(1)], councilPicks: [cand(2), cand(3)], govNoVote: false, councilNoVote: false },
      2,
    );
    expect(r.isOk()).toBe(true);
  });

  it("accepts abstaining on both ballots with zero picks", () => {
    const r = BallotSelectionRules.validate(
      { governorPicks: [], councilPicks: [], govNoVote: true, councilNoVote: true },
      3,
    );
    expect(r.isOk()).toBe(true);
  });

  it("accepts empty selection without abstaining (under the limit)", () => {
    const r = BallotSelectionRules.validate(
      { governorPicks: [], councilPicks: [], govNoVote: false, councilNoVote: false },
      1,
    );
    expect(r.isOk()).toBe(true);
  });

  it("rejects more than one GOVERNOR pick", () => {
    const r = BallotSelectionRules.validate(
      { governorPicks: [cand(1), cand(2)], councilPicks: [], govNoVote: false, councilNoVote: false },
      3,
    );
    expect(r.isErr()).toBe(true);
  });

  it("rejects a seatCount outside 1–3", () => {
    expect(
      BallotSelectionRules.validate(
        { governorPicks: [], councilPicks: [], govNoVote: false, councilNoVote: false },
        4,
      ).isErr(),
    ).toBe(true);
    expect(
      BallotSelectionRules.validate(
        { governorPicks: [], councilPicks: [], govNoVote: false, councilNoVote: false },
        0,
      ).isErr(),
    ).toBe(true);
  });
});
