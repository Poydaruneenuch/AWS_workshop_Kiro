/**
 * Append-only log primitives — SHA-256 Merkle tree (root + inclusion proofs)
 * and a tamper-evident hash chain.
 */
export {
  EMPTY_ROOT,
  leafHash,
  nodeHash,
  buildRoot,
  inclusionProof,
  verifyInclusion,
  hashToHex,
  hexToHash,
  type MerkleStep,
  type ProofPath,
} from "./merkle";
export {
  GENESIS_PREV,
  entryHash,
  HashChain,
  type ChainEntry,
} from "./hash-chain";
