/**
 * KeyShareRepository (CONSUMED) — persistence for trustee
 * {@link KeyShareSubmission}s (partial decryptions + DLEQ proofs). Implemented
 * by the infrastructure layer (Wave 4, Prisma + UnitOfWork).
 *
 * Idempotency: a submission is keyed by `(electionId, trusteeId)` — a trustee
 * submits once per election (data-model.md — unique). `save` is insert-or-ignore
 * on that key so a replayed submission is a no-op (the existing rows stand),
 * mirroring the idempotency contract the use case relies on.
 *
 * Pure TypeScript — no framework / IO imports.
 */
import type { KeyShareSubmission } from "../../domain";

/** Outcome of {@link KeyShareRepository.save}. */
export interface SaveKeyShareResult {
  /**
   * `true` when this call inserted a NEW submission; `false` when a submission
   * for the same `(electionId, trusteeId)` already existed (insert-or-ignore —
   * idempotency). The use case must NOT re-advance / re-audit on `false`.
   */
  readonly inserted: boolean;
}

/** Persistence for trustee key-share submissions (consumed by counting-results). */
export interface KeyShareRepository {
  /**
   * Insert-or-ignore on `unique(electionId, trusteeId)`. Returns
   * `{ inserted: false }` when a submission for that trustee already exists.
   */
  save(submission: KeyShareSubmission): Promise<SaveKeyShareResult>;

  /** Lists every trustee submission for an election (for combination at tally). */
  listByElection(electionId: string): Promise<KeyShareSubmission[]>;

  /** Counts the DISTINCT trustees that have submitted for an election. */
  countByElection(electionId: string): Promise<number>;
}
