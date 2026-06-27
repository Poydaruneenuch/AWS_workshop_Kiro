import { describe, expect, it } from "vitest";

import { CryptoArgumentError } from "../errors";
import {
  EMPTY_ROOT,
  GENESIS_PREV,
  HashChain,
  buildRoot,
  entryHash,
  hashToHex,
  hexToHash,
  inclusionProof,
  leafHash,
  verifyInclusion,
} from "./index";

const leaf = (s: string): Uint8Array => leafHash(new TextEncoder().encode(s));

describe("Merkle tree", () => {
  it("returns EMPTY_ROOT for no leaves", () => {
    expect(buildRoot([])).toEqual(EMPTY_ROOT);
  });

  it("a single-leaf tree roots at the leaf with an empty proof", () => {
    const leaves = [leaf("only")];
    const root = buildRoot(leaves);
    expect(root).toEqual(leaves[0]);
    const path = inclusionProof(0, leaves);
    expect(path.siblings).toHaveLength(0);
    expect(verifyInclusion(leaves[0], path, root)).toBe(true);
  });

  it("handles odd leaf counts (trailing duplication)", () => {
    const leaves = [leaf("a"), leaf("b"), leaf("c")];
    const root = buildRoot(leaves);
    for (let i = 0; i < leaves.length; i += 1) {
      expect(verifyInclusion(leaves[i], inclusionProof(i, leaves), root)).toBe(
        true,
      );
    }
  });

  it("rejects an out-of-range inclusion index", () => {
    const leaves = [leaf("a"), leaf("b")];
    expect(() => inclusionProof(-1, leaves)).toThrow(CryptoArgumentError);
    expect(() => inclusionProof(2, leaves)).toThrow(CryptoArgumentError);
  });

  it("hex round-trips a root", () => {
    const root = buildRoot([leaf("x"), leaf("y")]);
    expect(hexToHash(hashToHex(root))).toEqual(root);
    expect(hashToHex(root)).toHaveLength(64);
  });
});

describe("HashChain", () => {
  it("builds a chain anchored at genesis and verifies it", () => {
    const chain = HashChain.build([leaf("1"), leaf("2"), leaf("3")]);
    expect(chain[0].prevHash).toEqual(GENESIS_PREV);
    expect(chain[1].prevHash).toEqual(chain[0].entryHash);
    expect(HashChain.verify(chain)).toBe(true);
  });

  it("an empty chain verifies (no links)", () => {
    expect(HashChain.verify([])).toBe(true);
  });

  it("entryHash is deterministic", () => {
    const a = entryHash(GENESIS_PREV, leaf("payload"));
    const b = entryHash(GENESIS_PREV, leaf("payload"));
    expect(a).toEqual(b);
  });

  it("detects a broken genesis link", () => {
    const chain = HashChain.build([leaf("1"), leaf("2")]);
    const broken = [
      { ...chain[0], prevHash: new Uint8Array(32).fill(1) },
      chain[1],
    ];
    expect(HashChain.verify(broken)).toBe(false);
  });

  it("detects a tampered leaf hash", () => {
    const chain = HashChain.build([leaf("1"), leaf("2")]);
    const tamperedLeaf = Uint8Array.from(chain[1].leafHash);
    tamperedLeaf[0] ^= 0xff;
    const broken = [chain[0], { ...chain[1], leafHash: tamperedLeaf }];
    expect(HashChain.verify(broken)).toBe(false);
  });
});
