/**
 * AuditWriter port — append-only audit log with a tamper-evident hash chain
 * (implemented in infrastructure, task 8.x; `entryHash = hash(prevHash + payload)`).
 *
 * Pure TypeScript — no framework / IO imports. Adapters may throw
 * `DependencyUnavailableError` when the audit store is unavailable.
 */

import type { ActorType } from "../events/domain-event-envelope";

/** Caller-supplied fields for a new audit entry. */
export interface AuditRecordInput {
  /** Category of the actor responsible for the action. */
  readonly actorType: ActorType;
  /** Action name, e.g. "VoteCastRecorded". */
  readonly action: string;
  /** Optional reference to the affected entity (never ballot content). */
  readonly entityRef?: string;
  /** Optional non-sensitive metadata (must not break unlinkability). */
  readonly metadata?: Record<string, unknown>;
}

/** A persisted audit entry, including its position in the hash chain. */
export interface AuditRecord extends AuditRecordInput {
  /** Monotonic entry identifier. */
  readonly id: string;
  /** When the entry was recorded (ISO-8601). */
  readonly occurredAt: string;
  /** Hash of the previous entry (chain link). */
  readonly prevHash: string;
  /** Hash of this entry: `hash(prevHash + payload)`. */
  readonly entryHash: string;
}

/** Append-only audit writer contract. */
export interface AuditWriter {
  /** Appends an entry to the audit chain and returns the persisted record. */
  record(input: AuditRecordInput): Promise<AuditRecord>;
}
