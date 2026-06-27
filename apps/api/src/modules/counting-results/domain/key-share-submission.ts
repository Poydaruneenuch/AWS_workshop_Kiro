/**
 * KeyShareSubmission — entity capturing one trustee's verifiable partial
 * decryptions for an election (US-013.2). A trustee submits, for each
 * aggregated ciphertext that must be decrypted, a {@link PartialDecryption}
 * (`partial = s_i·c1`) together with its DLEQ proof.
 *
 * Identity / idempotency: a submission is keyed by `(electionId, trusteeId)` —
 * a trustee submits once per election (data-model.md — unique). The entity id
 * is that composite key.
 *
 * Pure TypeScript — no framework / IO imports. Holds curve-point partials in
 * memory; serialization to hex happens at the infrastructure edge.
 */
import type { PartialDecryption } from "@election/crypto";

import { Entity } from "../../../core/domain";

import { TrusteeId } from "./value-objects/trustee-id";

/** Fields needed to create / rehydrate a key-share submission. */
export interface KeyShareSubmissionInput {
  /** Election the submission belongs to. */
  readonly electionId: string;
  /** Trustee that produced the partial decryptions. */
  readonly trusteeId: TrusteeId;
  /** Verifiable partial decryptions (one per aggregated ciphertext), with DLEQ proofs. */
  readonly partials: readonly PartialDecryption[];
  /** When the submission was received. */
  readonly submittedAt: Date;
}

/** Builds the composite entity id `${electionId}:${trusteeId}`. */
function submissionId(electionId: string, trusteeId: TrusteeId): string {
  return `${electionId}:${trusteeId.value}`;
}

/** Entity: a trustee's verifiable partial decryptions for an election. */
export class KeyShareSubmission extends Entity<string> {
  private readonly _electionId: string;
  private readonly _trusteeId: TrusteeId;
  private readonly _partials: readonly PartialDecryption[];
  private readonly _submittedAt: Date;

  private constructor(input: KeyShareSubmissionInput) {
    super(submissionId(input.electionId, input.trusteeId));
    this._electionId = input.electionId;
    this._trusteeId = input.trusteeId;
    this._partials = [...input.partials];
    this._submittedAt = new Date(input.submittedAt.getTime());
  }

  /** Creates a new key-share submission. */
  static create(input: KeyShareSubmissionInput): KeyShareSubmission {
    return new KeyShareSubmission(input);
  }

  /** Rehydrates a key-share submission from persisted state. */
  static rehydrate(input: KeyShareSubmissionInput): KeyShareSubmission {
    return new KeyShareSubmission(input);
  }

  /** Election the submission belongs to. */
  get electionId(): string {
    return this._electionId;
  }

  /** Trustee that produced the partial decryptions. */
  get trusteeId(): TrusteeId {
    return this._trusteeId;
  }

  /** The contributing Shamir share index (shared by all partials in the submission). */
  get index(): number | undefined {
    return this._partials[0]?.index;
  }

  /** Verifiable partial decryptions (with DLEQ proofs). */
  get partials(): readonly PartialDecryption[] {
    return this._partials;
  }

  /** When the submission was received. */
  get submittedAt(): Date {
    return new Date(this._submittedAt.getTime());
  }
}
