/**
 * SealedBallotRepository (consumed) — *transient* staging for a confirmed
 * ballot's selections, awaiting vote-crypto encryption (D3-5). Implemented by
 * `PrismaSealedBallotRepository` in infrastructure (Phase 3) with
 * `unique(ballotSessionId)` (data-model.md).
 *
 * This is a staging area only — NOT durable vote storage. On confirm, the
 * selections are sealed here and handed to the {@link BallotConfirmationConsumerPort}
 * (vote-crypto, a Noop stub for now); once vote-crypto encrypts them (true E2E
 * client-side ciphertext will replace this server-side seal later) it deletes
 * the row. The application layer programs against this interface only.
 *
 * Pure TypeScript — no framework / IO imports.
 */

import type { BallotChoice } from "./ballot-draft-port";

/**
 * A confirmed ballot's sealed selections, staged for encryption. Carries the
 * routing context (session/election/district) plus the confirmed choices. This
 * server-side seal is the forward-compatible stand-in until vote-crypto's
 * client-side E2E ciphertext is available (Risk #1).
 */
export interface SealedBallot {
  /** Ballot session the seal belongs to (the storage key). */
  readonly ballotSessionId: string;
  /** Election the seal belongs to. */
  readonly electionId: string;
  /** District the seal belongs to (snapshot, for per-district routing). */
  readonly districtCode: string;
  /** The confirmed per-ballot choices to be encrypted. */
  readonly choices: readonly BallotChoice[];
  /** When the ballot was sealed (ISO-8601). */
  readonly sealedAt: string;
}

/** Transient store for sealed ballots awaiting vote-crypto encryption. */
export interface SealedBallotRepository {
  /** Stages a sealed ballot (overwrites any existing seal for the session). */
  save(sealed: SealedBallot): Promise<void>;

  /**
   * Returns the staged seal for `ballotSessionId`, or `null` when none exists
   * (not yet sealed, or already consumed by vote-crypto).
   */
  findByBallotSession(ballotSessionId: string): Promise<SealedBallot | null>;

  /** Deletes the staged seal for `ballotSessionId` (idempotent). */
  delete(ballotSessionId: string): Promise<void>;
}
