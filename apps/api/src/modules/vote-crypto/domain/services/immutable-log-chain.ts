/**
 * ImmutableLogChain — pure domain service over the append-only encrypted-vote
 * log. Wraps the `@election/crypto` hash-chain + Merkle primitives, working in
 * the domain's hex-string representation of {@link ImmutableLogEntry}.
 *
 * Responsibilities:
 *   - `append`        : derive the next {@link ImmutableLogEntry} from a leaf payload.
 *   - `verifyChain`   : detect mutation / insertion / non-tail deletion (P-VC2).
 *   - `merkleRoot`    : Merkle root over the in-order leaf hashes (for a checkpoint).
 *   - `inclusionProof`/`verifyInclusion` : prove a single leaf is in the published root.
 *
 * TAIL-TRUNCATION CAVEAT: a hash chain alone CANNOT detect that whole entries
 * were removed from the END of the log (the remaining prefix still verifies).
 * Tail truncation is detected by comparing against an EXTERNALLY published root
 * checkpoint ({@link merkleRoot} / `LogCheckpoint`) whose `upToSequence` exceeds
 * the truncated length — not by {@link verifyChain} on its own.
 *
 * Pure TypeScript — no framework / IO imports.
 */
import {
  type ChainEntry,
  type ProofPath,
  HashChain,
  buildRoot,
  hashToHex,
  hexToHash,
  inclusionProof as merkleInclusionProof,
  verifyInclusion as merkleVerifyInclusion,
} from "@election/crypto";

import { GENESIS_PREV_HEX, ImmutableLogEntry } from "../immutable-log-entry";

/** Inputs to append a new entry to the chain. */
export interface AppendInput {
  /** Ordering key for the new entry (predecessor's `sequence` + 1n, or 1n). */
  readonly sequence: bigint;
  /** Predecessor `entryHash` (hex); {@link GENESIS_PREV_HEX} for the first entry. */
  readonly prevEntryHashHex: string;
  /** The opaque vote token the entry refers to. */
  readonly voteToken: string;
  /** Canonical leaf payload bytes (e.g. `EncryptedVote.toLeafPayload()`). */
  readonly payloadBytes: Uint8Array;
  /** When the entry is appended. */
  readonly createdAt: Date;
}

/** Pure helpers for the append-only encrypted-vote log. */
export const ImmutableLogChain = {
  /** Genesis predecessor hash (hex) for the very first entry. */
  GENESIS_PREV_HEX,

  /**
   * Produces the next {@link ImmutableLogEntry} by hashing `payloadBytes` into a
   * leaf and chaining it onto `prevEntryHashHex`. Deterministic.
   */
  append(input: AppendInput): ImmutableLogEntry {
    return ImmutableLogEntry.create({
      sequence: input.sequence,
      voteToken: input.voteToken,
      prevHashHex: input.prevEntryHashHex,
      payload: input.payloadBytes,
      createdAt: input.createdAt,
    });
  },

  /**
   * Verifies the chain links recompute consistently from genesis: returns
   * `false` on any mutated leaf/entry hash, broken `prevHash` linkage, inserted
   * entry, or non-tail deletion. (See the tail-truncation caveat above.)
   */
  verifyChain(entries: readonly ImmutableLogEntry[]): boolean {
    const chain: ChainEntry[] = entries.map((e) => ({
      prevHash: hexToHash(e.prevHash),
      leafHash: hexToHash(e.leafHash),
      entryHash: hexToHash(e.entryHash),
    }));
    return HashChain.verify(chain);
  },

  /** Merkle root (hex) over the entries' leaf hashes, in sequence order. */
  merkleRoot(entries: readonly ImmutableLogEntry[]): string {
    return hashToHex(buildRoot(entries.map((e) => hexToHash(e.leafHash))));
  },

  /** Inclusion proof for the leaf at `index` within the ordered entries. */
  inclusionProof(index: number, entries: readonly ImmutableLogEntry[]): ProofPath {
    return merkleInclusionProof(
      index,
      entries.map((e) => hexToHash(e.leafHash)),
    );
  },

  /** Recomputes the root from a leaf hash (hex) + path and checks it matches `rootHex`. */
  verifyInclusion(leafHashHex: string, path: ProofPath, rootHex: string): boolean {
    return merkleVerifyInclusion(hexToHash(leafHashHex), path, hexToHash(rootHex));
  },
} as const;
