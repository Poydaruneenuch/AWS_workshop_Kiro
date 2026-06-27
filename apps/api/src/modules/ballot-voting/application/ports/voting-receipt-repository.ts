/**
 * VotingReceiptRepository (consumed) — durable persistence for the
 * {@link VotingReceipt} entity (US-009). Implemented by
 * `PrismaVotingReceiptRepository` in infrastructure (Phase 3), which enforces
 * `unique(ballotSessionId)` and `unique(trackingId)` (data-model.md).
 *
 * SECRECY (P-BV3): a persisted receipt holds only the opaque tracking id and
 * the confirmation instant — never any ballot content. The application layer
 * programs against this interface only.
 *
 * {@link VotingReceiptRepository.insertIfAbsent} is the insert-or-ignore
 * primitive on `unique(ballotSessionId)` (mirrors the BallotSessionRepository),
 * so two concurrent confirm calls that both load the DRAFT can never issue two
 * receipts — exactly one wins the insert; the loser replays the winner's
 * receipt idempotently (P-BV2) instead of surfacing a duplicate-key 500.
 *
 * Pure TypeScript — no framework / IO imports.
 */

import type { VotingReceipt } from "../../domain";

/** Outcome of an insert-or-ignore on `unique(ballotSessionId)`. */
export interface VotingReceiptInsertResult {
  /** True when this call inserted the receipt; false when one already existed. */
  readonly inserted: boolean;
  /** The authoritative persisted receipt for the ballot session. */
  readonly current: VotingReceipt;
}

/** Persistence contract for voting receipts (1:1 with a ballot session). */
export interface VotingReceiptRepository {
  /** Persists a newly issued receipt. */
  save(receipt: VotingReceipt): Promise<void>;

  /**
   * Inserts `receipt` iff no receipt exists for its `ballotSessionId`. Returns
   * the authoritative receipt either way — the existing one on a conflict
   * (`inserted: false`). This is the concurrency gate that keeps confirm
   * idempotent under racing requests (P-BV2): exactly one of N racing inserts
   * wins at the database, the rest fall through to the persisted winner.
   */
  insertIfAbsent(receipt: VotingReceipt): Promise<VotingReceiptInsertResult>;

  /**
   * Loads the receipt for `ballotSessionId`, or `null` when the session has not
   * been confirmed / no receipt was issued.
   */
  findByBallotSession(ballotSessionId: string): Promise<VotingReceipt | null>;
}
