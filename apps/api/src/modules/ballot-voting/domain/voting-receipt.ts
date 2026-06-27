/**
 * VotingReceipt — the proof-of-voting handed to the voter after confirming a
 * ballot (US-009).
 *
 * SECRECY (D3-6 / P-BV3): a receipt holds ONLY an opaque {@link TrackingIdentifier}
 * and the confirmation instant. It NEVER holds any candidate id, choice, or
 * ballot content. {@link VotingReceipt.toView} — the serialized projection —
 * therefore exposes exactly two keys: `trackingId` and `confirmedAt`.
 *
 * Identity: a receipt is 1:1 with its {@link BallotSession}, so the session id
 * is its identity (data-model.md unique(ballotSessionId)). Pure TypeScript — no
 * framework / IO imports.
 */

import { Entity } from "../../../core/domain";

import type { BallotSession } from "./ballot-session";
import { TrackingIdentifier } from "./value-objects/tracking-identifier";

/** Serialized, secrecy-safe projection of a {@link VotingReceipt}. */
export interface VotingReceiptView {
  /** Opaque tracking identifier (no ballot content). */
  readonly trackingId: string;
  /** When the ballot was confirmed (ISO-8601). */
  readonly confirmedAt: string;
}

/** Proof-of-voting entity — opaque tracking id + confirmation time only. */
export class VotingReceipt extends Entity<string> {
  private readonly _trackingId: TrackingIdentifier;
  private readonly _confirmedAt: Date;

  private constructor(ballotSessionId: string, trackingId: TrackingIdentifier, confirmedAt: Date) {
    super(ballotSessionId);
    this._trackingId = trackingId;
    this._confirmedAt = new Date(confirmedAt.getTime());
  }

  /**
   * Issues a receipt for a confirmed ballot. By construction it copies NOTHING
   * from the ballot's selections — only the opaque tracking id and the
   * confirmation instant — so ballot content can never leak through a receipt
   * (P-BV3).
   */
  static issue(ballot: BallotSession, trackingId: TrackingIdentifier, confirmedAt: Date): VotingReceipt {
    return new VotingReceipt(ballot.id, trackingId, confirmedAt);
  }

  /**
   * Rehydrates a receipt from persisted state (records no events).
   */
  static rehydrate(input: {
    ballotSessionId: string;
    trackingId: TrackingIdentifier;
    confirmedAt: Date;
  }): VotingReceipt {
    return new VotingReceipt(input.ballotSessionId, input.trackingId, input.confirmedAt);
  }

  /** The ballot session this receipt belongs to (the entity id). */
  get ballotSessionId(): string {
    return this.id;
  }

  /** The opaque tracking identifier. */
  get trackingId(): TrackingIdentifier {
    return this._trackingId;
  }

  /** When the ballot was confirmed. */
  get confirmedAt(): Date {
    return new Date(this._confirmedAt.getTime());
  }

  /**
   * Secrecy-safe serialized projection: exactly `{ trackingId, confirmedAt }`.
   * Deliberately omits the session id and any ballot content (P-BV3).
   */
  toView(): VotingReceiptView {
    return {
      trackingId: this._trackingId.value,
      confirmedAt: this._confirmedAt.toISOString(),
    };
  }
}
