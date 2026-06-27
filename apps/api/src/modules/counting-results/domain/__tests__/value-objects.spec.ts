import { describe, it, expect } from "vitest";

import { Threshold } from "../value-objects/threshold";
import { VoteCount } from "../value-objects/vote-count";
import { TrusteeId } from "../value-objects/trustee-id";
import { VerificationProof } from "../value-objects/verification-proof";

describe("Threshold", () => {
  it("accepts 1 <= k <= n", () => {
    const t = Threshold.create(2, 3).unwrap();
    expect(t.k).toBe(2);
    expect(t.n).toBe(3);
    expect(t.toString()).toBe("2-of-3");
  });

  it("allows k === n", () => {
    expect(Threshold.create(3, 3).isOk()).toBe(true);
  });

  it("rejects k < 1, n < 1, k > n, and non-integers", () => {
    expect(Threshold.create(0, 3).isErr()).toBe(true);
    expect(Threshold.create(2, 0).isErr()).toBe(true);
    expect(Threshold.create(4, 3).isErr()).toBe(true);
    expect(Threshold.create(1.5, 3).isErr()).toBe(true);
  });

  it("isMetBy reflects the threshold k", () => {
    const t = Threshold.create(3, 5).unwrap();
    expect(t.isMetBy(2)).toBe(false);
    expect(t.isMetBy(3)).toBe(true);
    expect(t.isMetBy(4)).toBe(true);
  });
});

describe("VoteCount", () => {
  it("accepts non-negative integers and adds", () => {
    const a = VoteCount.create(5).unwrap();
    const b = VoteCount.create(7).unwrap();
    expect(a.value).toBe(5);
    expect(a.add(b).value).toBe(12);
    expect(VoteCount.zero().value).toBe(0);
  });

  it("rejects negatives and non-integers", () => {
    expect(VoteCount.create(-1).isErr()).toBe(true);
    expect(VoteCount.create(1.5).isErr()).toBe(true);
  });
});

describe("TrusteeId", () => {
  it("accepts non-empty strings (trimmed)", () => {
    expect(TrusteeId.create("  trustee-1 ").unwrap().value).toBe("trustee-1");
  });

  it("rejects empty / blank strings", () => {
    expect(TrusteeId.create("").isErr()).toBe(true);
    expect(TrusteeId.create("   ").isErr()).toBe(true);
  });
});

describe("VerificationProof", () => {
  it("builds from a transcript and serializes", () => {
    const proof = VerificationProof.create({
      merkleRoot: "ab".repeat(32),
      partialProofs: [{ trusteeId: "t1", index: 1, proof: { challenge: "1", response: "2" } }],
      metadata: { electionId: "election-1", talliedAt: "2026-06-25T18:00:00.000Z" },
    }).unwrap();

    expect(proof.merkleRoot).toBe("ab".repeat(32));
    expect(proof.partialProofs).toHaveLength(1);
    expect(proof.toJSON().metadata).toEqual({
      electionId: "election-1",
      talliedAt: "2026-06-25T18:00:00.000Z",
    });
  });

  it("rejects an empty merkle root", () => {
    expect(
      VerificationProof.create({ merkleRoot: "", partialProofs: [] }).isErr(),
    ).toBe(true);
  });
});
