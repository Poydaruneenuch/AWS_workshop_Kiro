import { describe, it, expect } from "vitest";

import { BallotProof } from "../value-objects/ballot-proof";
import { EncryptedBallot } from "../value-objects/encrypted-ballot";
import { MerkleRootVo } from "../value-objects/merkle-root";
import { VoteToken } from "../value-objects/vote-token";

const ctHex = (n: number): { c1: string; c2: string } => ({ c1: `c1-${n}`, c2: `c2-${n}` });
const proofJson = (): { challenges: string[]; responses: string[] } => ({ challenges: ["1", "2"], responses: ["3", "4"] });

describe("VoteToken", () => {
  it("generates an opaque, non-empty, random value (no identity input)", () => {
    const a = VoteToken.generate();
    const b = VoteToken.generate();
    expect(a.value).toMatch(/^[0-9a-f]{32}$/);
    expect(a.value).not.toBe(b.value);
  });

  it("rebuilds from a persisted string and rejects empty", () => {
    expect(VoteToken.create("vt-123").unwrap().value).toBe("vt-123");
    expect(VoteToken.create("  vt-trim  ").unwrap().value).toBe("vt-trim");
    expect(VoteToken.create("").isErr()).toBe(true);
    expect(VoteToken.create("   ").isErr()).toBe(true);
  });

  it("compares structurally and stringifies to its value", () => {
    expect(VoteToken.create("x").unwrap().equals(VoteToken.create("x").unwrap())).toBe(true);
    expect(VoteToken.create("x").unwrap().equals(VoteToken.create("y").unwrap())).toBe(false);
    expect(VoteToken.create("tok").unwrap().toString()).toBe("tok");
  });
});

describe("EncryptedBallot", () => {
  it("accepts a well-shaped governor + council ciphertext set", () => {
    const r = EncryptedBallot.create({ governor: ctHex(0), council: [ctHex(1), ctHex(2)] });
    expect(r.isOk()).toBe(true);
    const eb = r.unwrap();
    expect(eb.governor).toEqual(ctHex(0));
    expect(eb.council).toHaveLength(2);
    expect(eb.toJSON()).toEqual({ governor: ctHex(0), council: [ctHex(1), ctHex(2)] });
  });

  it("accepts an empty council array", () => {
    expect(EncryptedBallot.create({ governor: ctHex(0), council: [] }).isOk()).toBe(true);
  });

  it("rejects a malformed governor or council ciphertext", () => {
    expect(EncryptedBallot.create({ governor: { c1: "", c2: "x" } as any, council: [] }).isErr()).toBe(true);
    expect(EncryptedBallot.create({ governor: ctHex(0), council: [{ c1: "x" } as any] }).isErr()).toBe(true);
    expect(EncryptedBallot.create({ governor: ctHex(0), council: "nope" as any }).isErr()).toBe(true);
  });
});

describe("BallotProof", () => {
  it("accepts a well-shaped governor + council proof set", () => {
    const r = BallotProof.create({ governor: proofJson(), council: [proofJson()] });
    expect(r.isOk()).toBe(true);
    expect(r.unwrap().council).toHaveLength(1);
    expect(r.unwrap().toJSON().governor).toEqual(proofJson());
  });

  it("rejects mismatched / empty / non-string proof arrays", () => {
    expect(BallotProof.create({ governor: { challenges: ["1"], responses: [] } as any, council: [] }).isErr()).toBe(true);
    expect(BallotProof.create({ governor: { challenges: [], responses: [] } as any, council: [] }).isErr()).toBe(true);
    expect(BallotProof.create({ governor: { challenges: [1], responses: [2] } as any, council: [] }).isErr()).toBe(true);
  });
});

describe("MerkleRootVo", () => {
  it("accepts a 64-char lowercase-hex root", () => {
    const root = "a".repeat(64);
    expect(MerkleRootVo.create(root).unwrap().value).toBe(root);
    expect(MerkleRootVo.create(root).unwrap().toString()).toBe(root);
  });

  it("rejects non-hex / wrong-length roots", () => {
    expect(MerkleRootVo.create("abc").isErr()).toBe(true);
    expect(MerkleRootVo.create("Z".repeat(64)).isErr()).toBe(true);
    expect(MerkleRootVo.create("A".repeat(64)).isErr()).toBe(true); // uppercase rejected
  });
});
