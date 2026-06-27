import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  HashChain,
  buildRoot,
  inclusionProof,
  leafHash,
  verifyInclusion,
  type ChainEntry,
} from "./index";

/**
 * P-VC2 — Immutable-log integrity: any honest chain verifies; mutating,
 * inserting, or (non-tail) deleting an entry is detected; and every in-tree
 * leaf has a valid Merkle inclusion proof against the published root.
 */
const leafArb = fc
  .uint8Array({ minLength: 1, maxLength: 48 })
  .map((p) => leafHash(p));
const leavesArb = fc.array(leafArb, { minLength: 1, maxLength: 64 });

interface TamperResult {
  readonly changed: boolean;
  readonly chain: ChainEntry[];
}

/** Applies one mutation/insertion/deletion; `changed` flags detectable tampers. */
function tamper(entries: ChainEntry[], seed: number): TamperResult {
  const mode = seed % 3;
  const copy: ChainEntry[] = entries.map((e) => ({
    prevHash: Uint8Array.from(e.prevHash),
    leafHash: Uint8Array.from(e.leafHash),
    entryHash: Uint8Array.from(e.entryHash),
  }));

  if (mode === 0) {
    // Mutate an entry's chain hash — always breaks recomputation.
    const k = seed % copy.length;
    copy[k].entryHash[0] ^= 0xff;
    return { changed: true, chain: copy };
  }

  if (mode === 1) {
    // Insert a bogus entry — breaks linkage at the insertion point.
    const k = seed % (copy.length + 1);
    copy.splice(k, 0, {
      prevHash: new Uint8Array(32).fill(7),
      leafHash: new Uint8Array(32).fill(9),
      entryHash: new Uint8Array(32).fill(11),
    });
    return { changed: true, chain: copy };
  }

  // Delete an entry — detectable unless it is the tail (a shorter, still
  // internally consistent chain).
  const k = seed % copy.length;
  copy.splice(k, 1);
  return { changed: k !== entries.length - 1, chain: copy };
}

describe("P-VC2: Merkle tree + hash chain integrity", () => {
  it("an honest chain always verifies", () => {
    fc.assert(
      fc.property(leavesArb, (leaves) => {
        expect(HashChain.verify(HashChain.build(leaves))).toBe(true);
      }),
    );
  });

  it("every in-tree leaf has a valid inclusion proof against the root", () => {
    fc.assert(
      fc.property(leavesArb, (leaves) => {
        const root = buildRoot(leaves);
        for (let i = 0; i < leaves.length; i += 1) {
          const path = inclusionProof(i, leaves);
          expect(verifyInclusion(leaves[i], path, root)).toBe(true);
        }
      }),
    );
  });

  it("a leaf not at the proven position fails inclusion", () => {
    fc.assert(
      fc.property(leavesArb, leafArb, fc.nat(), (leaves, alien, idxSeed) => {
        const root = buildRoot(leaves);
        const i = idxSeed % leaves.length;
        const path = inclusionProof(i, leaves);
        // An alien leaf that differs from the real one must not verify.
        fc.pre(Buffer.compare(Buffer.from(alien), Buffer.from(leaves[i])) !== 0);
        expect(verifyInclusion(alien, path, root)).toBe(false);
      }),
    );
  });

  it("mutating / inserting / deleting an entry is detected", () => {
    fc.assert(
      fc.property(leavesArb, fc.nat(), (leaves, seed) => {
        const chain = HashChain.build(leaves);
        const result = tamper(chain, seed);
        if (result.changed) {
          expect(HashChain.verify(result.chain)).toBe(false);
        } else {
          expect(HashChain.verify(result.chain)).toBe(true);
        }
      }),
    );
  });
});
