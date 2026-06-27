/**
 * BallotSessionRepository (consumed) — durable persistence for the
 * {@link BallotSession} aggregate (US-007/008). Implemented by
 * `PrismaBallotSessionRepository` in infrastructure (Phase 3), which enforces
 * the `unique(voterId, electionId)` constraint — one voting round per
 * (voter, election), the online-channel double-vote guard (data-model.md, D3-8).
 *
 * {@link insertIfAbsent} is the insert-or-ignore primitive that anchors that
 * uniqueness (mirrors voter-registration's `VoteCastRepository`), so concurrent
 * "load ballot" calls never create a second session. The application layer
 * programs against this interface only.
 *
 * Pure TypeScript — no framework / IO imports.
 */

import type { BallotSession } from "../../domain";

/** Outcome of an insert-or-ignore on `unique(voterId, electionId)`. */
export interface BallotSessionInsertResult {
  /** True when this call inserted the row; false when one already existed. */
  readonly inserted: boolean;
  /** The authoritative persisted session for `(voterId, electionId)`. */
  readonly current: BallotSession;
}

/** Persistence contract for ballot sessions. */
export interface BallotSessionRepository {
  /**
   * Inserts `session` iff no session exists for its `(voterId, electionId)`.
   * Returns the authoritative row either way — the existing one on a conflict.
   */
  insertIfAbsent(session: BallotSession): Promise<BallotSessionInsertResult>;

  /**
   * Loads the session for `(voterId, electionId)`, or `null` when the voter has
   * no session for that election.
   */
  findByVoterAndElection(voterId: string, electionId: string): Promise<BallotSession | null>;

  /** Persists state changes to an existing session (e.g. DRAFT → CONFIRMED). */
  save(session: BallotSession): Promise<void>;
}
