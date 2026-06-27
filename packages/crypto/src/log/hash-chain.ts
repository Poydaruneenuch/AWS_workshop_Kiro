/**
 * Append-only hash chain over SHA-256 — a tamper-evident linked log.
 *
 * Each entry links to the previous via `entryHash = SHA-256(prevHash ‖ leafHash)`,
 * with the first entry chained off a fixed {@link GENESIS_PREV}. Any mutation,
 * insertion, or non-tail deletion breaks the recomputed linkage, so
 * {@link HashChain.verify} returns `false`.
 *
 * Pure functions over `Uint8Array` — the basis for the immutable encrypted-vote
 * log (domain `ImmutableLogChain` builds on this).
 */
import { concatBytes } from "@noble/hashes/utils";

import { constantTimeEqual, sha256 } from "../primitives";

/** The genesis predecessor hash (32 zero bytes) for the first chain entry. */
export const GENESIS_PREV = new Uint8Array(32);

/** One link in the hash chain. */
export interface ChainEntry {
  /** Hash of the preceding entry (or {@link GENESIS_PREV} for the first). */
  readonly prevHash: Uint8Array;
  /** Hash of this entry's payload (the leaf). */
  readonly leafHash: Uint8Array;
  /** `SHA-256(prevHash ‖ leafHash)` — this entry's chain hash. */
  readonly entryHash: Uint8Array;
}

/** Computes a chain link hash from the predecessor hash and a leaf hash. */
export function entryHash(prevHash: Uint8Array, leaf: Uint8Array): Uint8Array {
  return sha256(concatBytes(prevHash, leaf));
}

/** Builds a well-formed chain from an ordered list of leaf hashes. */
function build(leafHashes: readonly Uint8Array[]): ChainEntry[] {
  const entries: ChainEntry[] = [];
  let prev = GENESIS_PREV;
  for (const leaf of leafHashes) {
    const eh = entryHash(prev, leaf);
    entries.push({ prevHash: prev, leafHash: leaf, entryHash: eh });
    prev = eh;
  }
  return entries;
}

/**
 * Recomputes the chain and returns `false` if any link is inconsistent: a
 * wrong genesis predecessor, a mismatched `entryHash`, or a broken `prevHash`
 * linkage (detecting mutation, insertion, and non-tail deletion).
 */
function verify(entries: readonly ChainEntry[]): boolean {
  let prev = GENESIS_PREV;
  for (const entry of entries) {
    if (!constantTimeEqual(entry.prevHash, prev)) {
      return false;
    }
    const expected = entryHash(entry.prevHash, entry.leafHash);
    if (!constantTimeEqual(entry.entryHash, expected)) {
      return false;
    }
    prev = entry.entryHash;
  }
  return true;
}

/** Hash-chain construction + integrity verification helpers. */
export const HashChain = {
  entryHash,
  build,
  verify,
} as const;
