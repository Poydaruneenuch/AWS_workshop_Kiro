/**
 * EncryptedVote — aggregate root of the EncryptedVoteLog aggregate: one
 * encrypted ballot stored WITHOUT any link to the voter (US-011 / US-012).
 *
 * CRITICAL — UNLINKABILITY (US-012.1 / P-VC1): this aggregate MUST NOT contain
 * or accept any identity field — no voterId, nationalId(Hash), or
 * ballotSessionId. Its only locator is the opaque, random {@link VoteToken}.
 * The remaining fields are the election/district routing keys and the encrypted
 * payload (ciphertext + well-formedness proof). The server never holds plaintext.
 *
 * `create` records the `crypto.vote.submitted` domain event (payload
 * `{ voteToken, occurredAt }` only). `rehydrate` records no event.
 *
 * Deterministic: callers pass `submittedAt` (a Clock value). Pure TypeScript —
 * no framework / IO imports.
 */
import { AggregateRoot } from "../../../core/domain";

import { CryptoVoteSubmittedEvent } from "./events/crypto-vote-submitted.event";
import { BallotProof } from "./value-objects/ballot-proof";
import { EncryptedBallot } from "./value-objects/encrypted-ballot";
import { VoteToken } from "./value-objects/vote-token";

/** Fields needed to create / rehydrate an encrypted vote (NO identity field). */
export interface EncryptedVoteInput {
  /** Opaque, anonymous locator (also the idempotency key). */
  readonly voteToken: VoteToken;
  /** Election the vote belongs to. */
  readonly electionId: string;
  /** District the vote belongs to (per-district tally key; accepted quasi-id). */
  readonly districtCode: string;
  /** Serialized ElGamal ciphertexts (governor + council[]). No plaintext. */
  readonly ciphertext: EncryptedBallot;
  /** Serialized Chaum-Pedersen well-formedness proofs. */
  readonly proof: BallotProof;
  /** When the vote was submitted. */
  readonly submittedAt: Date;
}

/** Aggregate root: a single encrypted, unlinkable vote. */
export class EncryptedVote extends AggregateRoot<string> {
  private readonly _voteToken: VoteToken;
  private readonly _electionId: string;
  private readonly _districtCode: string;
  private readonly _ciphertext: EncryptedBallot;
  private readonly _proof: BallotProof;
  private readonly _submittedAt: Date;

  private constructor(input: EncryptedVoteInput) {
    // Identity of the aggregate IS the opaque vote token — never a voter id.
    super(input.voteToken.value);
    this._voteToken = input.voteToken;
    this._electionId = input.electionId;
    this._districtCode = input.districtCode;
    this._ciphertext = input.ciphertext;
    this._proof = input.proof;
    this._submittedAt = new Date(input.submittedAt.getTime());
  }

  /**
   * Creates a new encrypted vote and records `crypto.vote.submitted`
   * (`{ voteToken, occurredAt }` — no identity, no content). Callers MUST have
   * verified the proof first (fail-closed precondition, P-VC4).
   */
  static create(input: EncryptedVoteInput): EncryptedVote {
    const vote = new EncryptedVote(input);
    vote.addDomainEvent(new CryptoVoteSubmittedEvent(input.voteToken.value, vote._submittedAt));
    return vote;
  }

  /** Rehydrates an encrypted vote from persisted state (records no event). */
  static rehydrate(input: EncryptedVoteInput): EncryptedVote {
    return new EncryptedVote(input);
  }

  /** The opaque, anonymous vote token. */
  get voteToken(): VoteToken {
    return this._voteToken;
  }

  /** Election the vote belongs to. */
  get electionId(): string {
    return this._electionId;
  }

  /** District the vote belongs to. */
  get districtCode(): string {
    return this._districtCode;
  }

  /** Serialized ciphertexts (governor + council[]). */
  get ciphertext(): EncryptedBallot {
    return this._ciphertext;
  }

  /** Serialized well-formedness proofs. */
  get proof(): BallotProof {
    return this._proof;
  }

  /** When the vote was submitted. */
  get submittedAt(): Date {
    return new Date(this._submittedAt.getTime());
  }

  /**
   * Canonical leaf payload for the immutable log: a deterministic UTF-8 encoding
   * of `{ voteToken, ciphertext, proof }` (NO identity). Hashed via
   * `@election/crypto` `leafHash` to produce an {@link ImmutableLogEntry}'s leaf.
   */
  toLeafPayload(): Uint8Array {
    const canonical = JSON.stringify({
      voteToken: this._voteToken.value,
      ciphertext: this._ciphertext.toJSON(),
      proof: this._proof.toJSON(),
    });
    return new TextEncoder().encode(canonical);
  }

  /** Plain serializable projection (the persisted row, identity-free). */
  toView(): {
    voteToken: string;
    electionId: string;
    districtCode: string;
    ciphertext: ReturnType<EncryptedBallot["toJSON"]>;
    proof: ReturnType<BallotProof["toJSON"]>;
    submittedAt: string;
  } {
    return {
      voteToken: this._voteToken.value,
      electionId: this._electionId,
      districtCode: this._districtCode,
      ciphertext: this._ciphertext.toJSON(),
      proof: this._proof.toJSON(),
      submittedAt: this._submittedAt.toISOString(),
    };
  }
}
