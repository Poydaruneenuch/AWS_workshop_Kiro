import { describe, it, expect } from "vitest";

import { partialDecrypt, thresholdKeyPair, encrypt, randomScalar } from "@election/crypto";

import { TallyResult } from "../tally-result";
import { DistrictResult } from "../district-result";
import { KeyShareSubmission } from "../key-share-submission";
import { VoteCount } from "../value-objects/vote-count";
import { TrusteeId } from "../value-objects/trustee-id";
import { VerificationProof } from "../value-objects/verification-proof";

function vc(n: number): VoteCount {
  return VoteCount.create(n).unwrap();
}

describe("TallyResult", () => {
  const transcript = VerificationProof.create({ merkleRoot: "ab".repeat(32), partialProofs: [] }).unwrap();

  it("holds governor counts + turnout/no-vote and reconciles turnout", () => {
    const result = TallyResult.create({
      electionId: "election-1",
      governorCounts: new Map([
        ["cand-a", vc(40)],
        ["cand-b", vc(35)],
      ]),
      turnout: vc(100),
      noVoteGovernor: vc(25),
      transcript,
    });

    expect(result.id).toBe("election-1");
    expect(result.totalGovernorVotes().value).toBe(75);
    expect(result.isTurnoutReconciled()).toBe(true); // 75 + 25 = 100
  });

  it("detects turnout mismatch", () => {
    const result = TallyResult.create({
      electionId: "election-1",
      governorCounts: new Map([["cand-a", vc(40)]]),
      turnout: vc(100),
      noVoteGovernor: vc(25),
      transcript,
    });
    expect(result.isTurnoutReconciled()).toBe(false); // 40 + 25 != 100
  });

  it("returns defensive copies of counts", () => {
    const counts = new Map([["cand-a", vc(1)]]);
    const result = TallyResult.create({
      electionId: "e",
      governorCounts: counts,
      turnout: vc(1),
      noVoteGovernor: vc(0),
      transcript,
    });
    result.governorCounts.set("cand-b", vc(99));
    expect(result.governorCounts.has("cand-b")).toBe(false);
  });
});

describe("DistrictResult", () => {
  it("keys by (electionId, districtCode) and sums council votes", () => {
    const d = DistrictResult.create({
      electionId: "election-1",
      districtCode: "BKK-01",
      councilCounts: new Map([
        ["cand-x", vc(10)],
        ["cand-y", vc(20)],
      ]),
      noVoteCouncil: vc(5),
    });
    expect(d.id).toBe("election-1:BKK-01");
    expect(d.totalCouncilVotes().value).toBe(30);
    expect(d.noVoteCouncil.value).toBe(5);
  });
});

describe("KeyShareSubmission", () => {
  it("keys by (electionId, trusteeId) and exposes the share index", () => {
    const { shares } = thresholdKeyPair(undefined, 2, 3);
    const ct = encrypt(thresholdKeyPair(undefined, 2, 3).pk, 1, randomScalar());
    const partial = partialDecrypt(shares[0], ct.c1);

    const submission = KeyShareSubmission.create({
      electionId: "election-1",
      trusteeId: TrusteeId.create("trustee-1").unwrap(),
      partials: [partial],
      submittedAt: new Date("2026-06-25T18:00:00.000Z"),
    });

    expect(submission.id).toBe("election-1:trustee-1");
    expect(submission.index).toBe(shares[0].index);
    expect(submission.partials).toHaveLength(1);
  });
});
