/**
 * BallotConfirmationConsumerPort (provided-for-downstream) — the hand-off point
 * where a confirmed, sealed ballot is passed downstream for end-to-end
 * encryption (D3-5).
 *
 * vote-crypto will *implement* this port (encrypt + append to the immutable
 * bulletin board, then delete the staged {@link SealedBallot}). Until that unit
 * is built, ballot-voting wires a `NoopBallotConfirmationConsumer` stub in
 * infrastructure (Phase 4) so confirm stays functional. For this unit it is a
 * consumed dependency behind a stable interface — the implementation is
 * replaceable without touching the application layer.
 *
 * SECRECY: the consumer receives the sealed selections (to encrypt them) but
 * ballot-voting itself never persists vote content durably and never leaks it
 * into the receipt / audit (P-BV3).
 *
 * Pure TypeScript — no framework / IO imports.
 */

import type { SealedBallot } from "./sealed-ballot-repository";

/**
 * The durable receipt locator a downstream consumer (vote-crypto) may return so
 * ballot-voting can print it on the voting receipt (MJ-4 / US-015): it equals
 * the `voteToken` the encrypted vote was stored under, and verifies via the
 * vote-crypto Merkle inclusion proof.
 */
export interface BallotConfirmationReceiptRef {
  /** Opaque durable locator (= vote-crypto `voteToken`) for the receipt. */
  readonly trackingId: string;
}

/**
 * Result of accepting a confirmed ballot. Backward-compatible: a consumer that
 * does not produce a durable locator (e.g. the Noop stub) returns `void`; the
 * vote-crypto consumer returns a {@link BallotConfirmationReceiptRef}.
 */
export type BallotConfirmationResult = void | BallotConfirmationReceiptRef;

/** Downstream consumer of confirmed, sealed ballots (vote-crypto). */
export interface BallotConfirmationConsumerPort {
  /**
   * Accepts a confirmed sealed ballot for encryption. Invoked once per confirm
   * (the first, non-idempotent confirm). Implementations must be resilient and
   * idempotent on `ballotSessionId` (at-least-once delivery).
   *
   * MJ-4: MAY return a {@link BallotConfirmationReceiptRef} carrying the durable
   * receipt locator (`trackingId` = vote-crypto `voteToken`). When present,
   * ballot-voting adopts it as the receipt's tracking id (US-015); otherwise it
   * keeps the opaque generated tracking id (backward-compatible).
   */
  acceptConfirmedBallot(sealed: SealedBallot): Promise<BallotConfirmationResult>;
}
