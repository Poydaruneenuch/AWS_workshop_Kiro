/**
 * Binary Merkle tree over SHA-256 — root computation + inclusion proofs.
 *
 * Domain-separated hashing (distinct prefixes for leaves vs. internal nodes)
 * guards against second-preimage / type-confusion attacks. Odd levels duplicate
 * the trailing node (Bitcoin-style). `buildRoot` consumes *leaf hashes*; raw
 * payloads should be passed through {@link leafHash} first.
 *
 * Pure functions over `Uint8Array` — used to publish a tamper-evident root for
 * the encrypted-vote bulletin board and to prove a single vote's inclusion.
 */
import { bytesToHex, concatBytes, hexToBytes } from "@noble/hashes/utils";

import { CryptoArgumentError } from "../errors";
import { constantTimeEqual, sha256 } from "../primitives";

/** Domain-separation prefix for leaf hashing. */
const LEAF_PREFIX = Uint8Array.from([0x00]);
/** Domain-separation prefix for internal-node hashing. */
const NODE_PREFIX = Uint8Array.from([0x01]);

/** Root of the empty tree — `SHA-256("")`-domain-separated marker. */
export const EMPTY_ROOT = sha256(LEAF_PREFIX);

/** One step of an inclusion path: a sibling hash and which side it sits on. */
export interface MerkleStep {
  /** The sibling node hash. */
  readonly hash: Uint8Array;
  /** `true` when the sibling is the right child (current node is the left). */
  readonly isRight: boolean;
}

/** An inclusion proof: the leaf index plus the sibling path to the root. */
export interface ProofPath {
  /** Index of the proven leaf within the original leaf list. */
  readonly index: number;
  /** Sibling hashes from the leaf level up to (but excluding) the root. */
  readonly siblings: MerkleStep[];
}

/** Hashes a raw payload into a domain-separated leaf hash. */
export function leafHash(payload: Uint8Array): Uint8Array {
  return sha256(concatBytes(LEAF_PREFIX, payload));
}

/** Hashes an ordered pair of child hashes into their parent node hash. */
export function nodeHash(left: Uint8Array, right: Uint8Array): Uint8Array {
  return sha256(concatBytes(NODE_PREFIX, left, right));
}

/** Builds every tree level bottom-up, from leaf hashes to the root. */
function buildLevels(leaves: readonly Uint8Array[]): Uint8Array[][] {
  const levels: Uint8Array[][] = [leaves.slice()];
  let level = levels[0];
  while (level.length > 1) {
    const next: Uint8Array[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i];
      const right = i + 1 < level.length ? level[i + 1] : level[i];
      next.push(nodeHash(left, right));
    }
    levels.push(next);
    level = next;
  }
  return levels;
}

/** Computes the Merkle root of a list of leaf hashes. Empty → {@link EMPTY_ROOT}. */
export function buildRoot(leaves: readonly Uint8Array[]): Uint8Array {
  if (leaves.length === 0) {
    return EMPTY_ROOT;
  }
  const levels = buildLevels(leaves);
  return levels[levels.length - 1][0];
}

/** Produces an inclusion proof for the leaf at `index`. */
export function inclusionProof(
  index: number,
  leaves: readonly Uint8Array[],
): ProofPath {
  if (!Number.isInteger(index) || index < 0 || index >= leaves.length) {
    throw new CryptoArgumentError(
      `inclusion index ${index} out of range [0, ${leaves.length})`,
    );
  }
  const levels = buildLevels(leaves);
  const siblings: MerkleStep[] = [];
  let idx = index;
  for (let l = 0; l < levels.length - 1; l += 1) {
    const level = levels[l];
    const isLeft = idx % 2 === 0;
    const siblingIdx = isLeft
      ? idx + 1 < level.length
        ? idx + 1
        : idx
      : idx - 1;
    siblings.push({ hash: level[siblingIdx], isRight: isLeft });
    idx = Math.floor(idx / 2);
  }
  return { index, siblings };
}

/** Recomputes the root from a leaf + path and checks it matches `root`. */
export function verifyInclusion(
  leaf: Uint8Array,
  path: ProofPath,
  root: Uint8Array,
): boolean {
  let acc = leaf;
  for (const step of path.siblings) {
    acc = step.isRight ? nodeHash(acc, step.hash) : nodeHash(step.hash, acc);
  }
  return constantTimeEqual(acc, root);
}

/** Lowercase-hex encoding of a hash / root. */
export function hashToHex(hash: Uint8Array): string {
  return bytesToHex(hash);
}

/** Decodes a lowercase-hex hash / root back into bytes. */
export function hexToHash(hex: string): Uint8Array {
  return hexToBytes(hex);
}
