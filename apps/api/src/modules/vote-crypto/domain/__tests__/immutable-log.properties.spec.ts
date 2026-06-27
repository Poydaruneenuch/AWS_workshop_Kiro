import { describe, it, expect } from "vitest";
import fc from "fast-check";

import { ImmutableLogChain } from "../services/immutable-log-chain";
import { ImmutableLogEntry } from "../immutable-log-entry";
import { GENESIS_PREV_HEX } from "../immutable-log-entry";

/**
 * P-VC2 (domain level) — Immutable-log integrity (append-only, tamper-evident,
 * US-011.3). Builds a chain via `ImmutableLogChain.append`; the chain verifies;
 * any mutation / insertion / non-tail deletion makes `verifyChain` false; every
 * in-tree leaf has a Merkle inclusion proof valid against the published root.
 *
 * Test Configuration (correctness.md): 300 runs, shrinking enabled. Pure domain
 * logic only.
 */

const payloadArb = fc.uint8Array({ minLength: 1, maxLength: 48 });

/** Builds a well-formed chain from an ordered list of leaf payloads. */
function buildChain(payloads: readonly Uint8Array[]): ImmutableLogEntry[] {
  const entries: ImmutableLogEntry[] = [];
  let prev = GENESIS_PREV_HEX;
  let seq = 1n;
  for (const payload of payloads) {
    const entry = ImmutableLogChain.append({
      sequence: seq,
      prevEntryHashHex: prev,
      voteToken: `vt-${seq}`,
      payloadBytes: payload,
      createdAt: new Date(0),
    });
    entries.push(entry);
    prev = entry.entryHash;
    seq += 1n;
  }
  return entries;
}

const flip = (hex: string): string => (hex[0] === "0" ? `f${hex.slice(1)}` : `0${hex.slice(1)}`);

describe("P-VC2: Immutable-log integrity (domain)", () => {
  it("a freshly built chain verifies, and every leaf has a valid inclusion proof", () => {
    fc.assert(
      fc.property(fc.array(payloadArb, { minLength: 1, maxLength: 60 }), (payloads) => {
        const entries = buildChain(payloads);
        expect(ImmutableLogChain.verifyChain(entries)).toBe(true);

        const root = ImmutableLogChain.merkleRoot(entries);
        for (let i = 0; i < entries.length; i += 1) {
          const path = ImmutableLogChain.inclusionProof(i, entries);
          expect(ImmutableLogChain.verifyInclusion(entries[i].leafHash, path, root)).toBe(true);
        }
      }),
      { numRuns: 300 },
    );
  });

  it("mutating any entry's leaf breaks verification", () => {
    fc.assert(
      fc.property(fc.array(payloadArb, { minLength: 1, maxLength: 40 }), fc.nat(), (payloads, seed) => {
        const entries = buildChain(payloads);
        const idx = seed % entries.length;
        const target = entries[idx];
        const tampered = [...entries];
        tampered[idx] = ImmutableLogEntry.rehydrate({
          sequence: target.sequence,
          voteToken: target.voteToken,
          leafHash: flip(target.leafHash), // mutate the leaf — entryHash no longer matches
          prevHash: target.prevHash,
          entryHash: target.entryHash,
          createdAt: target.createdAt,
        });
        expect(ImmutableLogChain.verifyChain(tampered)).toBe(false);
      }),
      { numRuns: 300 },
    );
  });

  it("inserting an entry in the middle breaks the chain linkage", () => {
    fc.assert(
      fc.property(fc.array(payloadArb, { minLength: 2, maxLength: 40 }), fc.nat(), (payloads, seed) => {
        const entries = buildChain(payloads);
        const idx = seed % entries.length;
        const inserted = ImmutableLogChain.append({
          sequence: 999n,
          prevEntryHashHex: GENESIS_PREV_HEX,
          voteToken: "vt-inserted",
          payloadBytes: new TextEncoder().encode("inserted"),
          createdAt: new Date(0),
        });
        const tampered = [...entries.slice(0, idx), inserted, ...entries.slice(idx)];
        expect(ImmutableLogChain.verifyChain(tampered)).toBe(false);
      }),
      { numRuns: 300 },
    );
  });

  it("deleting a non-tail entry breaks the chain linkage", () => {
    fc.assert(
      fc.property(fc.array(payloadArb, { minLength: 2, maxLength: 40 }), fc.nat(), (payloads, seed) => {
        const entries = buildChain(payloads);
        // pick a non-tail index to delete
        const idx = seed % (entries.length - 1);
        const tampered = [...entries.slice(0, idx), ...entries.slice(idx + 1)];
        expect(ImmutableLogChain.verifyChain(tampered)).toBe(false);
      }),
      { numRuns: 300 },
    );
  });
});
