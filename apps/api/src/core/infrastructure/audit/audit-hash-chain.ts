/**
 * Audit hash-chain core (core/infrastructure/audit, task 8.1).
 *
 * A **pure**, framework/IO-free implementation of the tamper-evident audit hash
 * chain described in data-model.md and correctness.md (P1):
 *
 *     entryHash = hash(prevHash + canonical(payload))
 *
 * Each entry links to its predecessor through `prevHash`, so any modification,
 * insertion, or mid-chain deletion breaks the recomputed chain. This module has
 * **no** dependency on NestJS, Prisma, or any IO — it uses only Node's built-in
 * `crypto` (a deterministic, synchronous primitive) so the property-based tests
 * (P1) can exercise it in isolation.
 *
 * Anchoring note: a hash chain on its own cannot detect truncation of the
 * *tail* (dropping the last k entries leaves a shorter-but-valid chain). The
 * append-only DB trigger (migration) plus an external length/anchor commitment
 * (a future public bulletin board / observer-facing transparency layer, FA-06,
 * currently deferred) close that gap. Mid-chain tamper / insert /
 * delete are all detected here.
 */
import { createHash } from "node:crypto";

/** Hash algorithm for the chain (hex-encoded digest). */
export const AUDIT_HASH_ALGORITHM = "sha256" as const;

/**
 * Genesis hash — the `prevHash` of the very first entry. A fixed, well-known
 * sentinel so the first link is deterministic and verifiable.
 */
export const GENESIS_HASH = "0".repeat(64);

/** Separator between `prevHash` and the canonical payload before hashing. */
const HASH_SEPARATOR = "\n";

/**
 * Payload fields that participate in an entry's hash. Mirrors the persisted
 * `AuditEntry` columns that are integrity-relevant (never ballot content).
 */
export interface AuditChainPayload {
  /** Category of the actor responsible for the action. */
  readonly actorType: string;
  /** Action name, e.g. "VoteCastRecorded". */
  readonly action: string;
  /** Optional reference to the affected entity (never ballot content). */
  readonly entityRef?: string;
  /** When the entry was recorded (ISO-8601). */
  readonly occurredAt: string;
  /** Optional non-sensitive metadata (must not break unlinkability). */
  readonly metadata?: Record<string, unknown>;
}

/** A single position in the audit hash chain. */
export interface AuditChainEntry {
  /** Zero-based position of this entry in the chain. */
  readonly sequence: number;
  /** Integrity-relevant payload of this entry. */
  readonly payload: AuditChainPayload;
  /** Hash of the previous entry (`GENESIS_HASH` for the first). */
  readonly prevHash: string;
  /** Hash of this entry: `hash(prevHash + canonical(payload))`. */
  readonly entryHash: string;
}

/**
 * Deterministically serialises a JSON-compatible value with object keys sorted
 * recursively, so logically-equal payloads always produce the same string (and
 * thus the same hash) regardless of key insertion order. Unicode (e.g. Thai)
 * is preserved by `JSON.stringify`.
 */
export function canonicalize(value: unknown): string {
  return JSON.stringify(canonicalValue(value));
}

/** Recursively rebuilds a value with sorted object keys and dropped `undefined`. */
function canonicalValue(value: unknown): unknown {
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => canonicalValue(item));
  }
  const source = value as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const key of Object.keys(source).sort()) {
    const entry = source[key];
    // Drop `undefined` so optional fields don't perturb the canonical form.
    if (entry !== undefined) {
      result[key] = canonicalValue(entry);
    }
  }
  return result;
}

/**
 * Computes an entry's hash from the previous hash and its payload:
 * `hash(prevHash + separator + canonical(payload))`.
 */
export function computeEntryHash(
  prevHash: string,
  payload: AuditChainPayload,
): string {
  return createHash(AUDIT_HASH_ALGORITHM)
    .update(prevHash)
    .update(HASH_SEPARATOR)
    .update(canonicalize(payload))
    .digest("hex");
}

/**
 * Builds a fully-linked audit chain from an ordered list of payloads. Each
 * entry's `prevHash` is the previous entry's `entryHash`, anchored at
 * {@link GENESIS_HASH}.
 */
export function buildAuditChain(
  payloads: ReadonlyArray<AuditChainPayload>,
): AuditChainEntry[] {
  const entries: AuditChainEntry[] = [];
  let prevHash = GENESIS_HASH;
  payloads.forEach((payload, sequence) => {
    const entryHash = computeEntryHash(prevHash, payload);
    entries.push({ sequence, payload, prevHash, entryHash });
    prevHash = entryHash;
  });
  return entries;
}

/**
 * Verifies a chain's integrity. Returns `true` iff, for every entry in order,
 * (a) its `prevHash` equals the previous entry's `entryHash` (genesis for the
 * first), and (b) its `entryHash` equals the recomputed
 * `hash(prevHash + canonical(payload))`. Any modification, insertion, or
 * mid-chain deletion makes one of these checks fail.
 *
 * An empty chain is vacuously valid.
 */
export function verifyChain(entries: ReadonlyArray<AuditChainEntry>): boolean {
  let expectedPrevHash = GENESIS_HASH;
  for (const entry of entries) {
    if (entry.prevHash !== expectedPrevHash) {
      return false;
    }
    if (computeEntryHash(entry.prevHash, entry.payload) !== entry.entryHash) {
      return false;
    }
    expectedPrevHash = entry.entryHash;
  }
  return true;
}

/** Appends a new payload to an existing chain, returning the new entry. */
export function appendToChain(
  prevEntryHash: string,
  sequence: number,
  payload: AuditChainPayload,
): AuditChainEntry {
  const entryHash = computeEntryHash(prevEntryHash, payload);
  return { sequence, payload, prevHash: prevEntryHash, entryHash };
}
