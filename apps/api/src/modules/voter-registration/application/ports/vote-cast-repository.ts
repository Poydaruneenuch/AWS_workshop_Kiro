/**
 * VoteCastRepository — unit-local application port for the {@link VoteCastStatus}
 * aggregate (US-003 / US-004).
 *
 * The `unique(voterId, electionId)` constraint is the source of truth for the
 * "one person, one vote" invariant (D3-6, correctness.md P-VR1): {@link insertIfAbsent}
 * is an idempotent insert-or-ignore on that key, so concurrent / retried /
 * multi-channel attempts can never create a second recorded cast. Implemented
 * by `PrismaVoteCastRepository` in infrastructure (Phase 3); the application
 * layer programs against this interface only.
 *
 * Pure TypeScript — no framework / IO imports.
 */

import type { VoteCastStatus } from "../../domain";

/** Outcome of an insert-or-ignore on the `unique(voterId, electionId)` key. */
export interface VoteCastInsertResult {
  /**
   * Whether this call inserted the row. `false` means a cast already existed
   * for `(voterId, electionId)` and this call was ignored (idempotent replay).
   */
  readonly inserted: boolean;
  /**
   * The authoritative persisted cast for `(voterId, electionId)` — the freshly
   * inserted one when `inserted` is true, otherwise the pre-existing one.
   */
  readonly current: VoteCastStatus;
}

/** Persistence contract for vote-cast statuses. */
export interface VoteCastRepository {
  /**
   * Idempotent insert-or-ignore keyed by `unique(voterId, electionId)`. Inserts
   * `status` when absent (`inserted: true`); otherwise leaves the existing row
   * untouched and returns it (`inserted: false`). Never raises a duplicate-key
   * error — it is the idempotency boundary for MarkVoteCast (P-VR1).
   */
  insertIfAbsent(status: VoteCastStatus): Promise<VoteCastInsertResult>;

  /** Loads the cast for `(voterId, electionId)`, or `null` when none exists. */
  findByVoterAndElection(voterId: string, electionId: string): Promise<VoteCastStatus | null>;

  /**
   * Lists all casts currently in `PENDING_RECONCILIATION`, optionally scoped to
   * a single `electionId` (omit for all elections). Used by reconciliation
   * (US-004) — backed by `index(state)`.
   */
  listPending(electionId?: string): Promise<VoteCastStatus[]>;

  /**
   * Persists a state transition on an existing cast (e.g. PENDING → RECONCILED
   * / DUPLICATE_DETECTED after reconciliation).
   */
  save(status: VoteCastStatus): Promise<void>;
}
