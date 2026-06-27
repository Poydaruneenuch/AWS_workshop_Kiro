/**
 * VerificationProof — the universal-verifiability transcript published with a
 * {@link TallyResult} (US-014.3). It bundles everything a third party needs to
 * re-check the count WITHOUT any trustee secret:
 *
 *   - `merkleRoot`     : the encrypted-vote log root the tally was computed over
 *                        (snapshot from vote-crypto — ties the result to a fixed
 *                        ballot set).
 *   - `partialProofs`  : the per-trustee DLEQ proofs (JSON) attesting each
 *                        partial decryption was formed with the share that backs
 *                        the trustee's published share public key.
 *   - `metadata`       : tally metadata (election id, when tallied, threshold,
 *                        candidate ordering, etc.) — opaque, serializable.
 *
 * The transcript carries NO ballot content and NO voter identity — only public,
 * verifiable artefacts. Immutable. Pure TypeScript — no framework / IO imports.
 */
import type { DleqProofJson } from "@election/crypto";

import { ValueObject } from "../../../../core/domain";
import { Result, ok, err } from "../../../../core/domain";
import { ValidationError, AppError } from "../../../../core/domain";

/** A single trustee's verifiable partial-decryption proof (JSON form). */
export interface TrusteeProofRecord {
  /** The trustee that produced the partial decryption. */
  readonly trusteeId: string;
  /** The contributing share's Shamir index. */
  readonly index: number;
  /** The DLEQ proof (decimal-string scalars) — JSON-safe. */
  readonly proof: DleqProofJson;
}

type VerificationProofProps = {
  readonly merkleRoot: string;
  readonly partialProofs: readonly TrusteeProofRecord[];
  readonly metadata: Readonly<Record<string, unknown>>;
};

/** Immutable, JSON-safe universal-verifiability transcript. */
export class VerificationProof extends ValueObject<VerificationProofProps> {
  private constructor(props: VerificationProofProps) {
    super(props);
  }

  /** The encrypted-vote log Merkle root the tally was computed over. */
  get merkleRoot(): string {
    return this.props.merkleRoot;
  }

  /** The per-trustee DLEQ proofs (JSON). */
  get partialProofs(): readonly TrusteeProofRecord[] {
    return this.props.partialProofs;
  }

  /** Opaque, serializable tally metadata. */
  get metadata(): Readonly<Record<string, unknown>> {
    return this.props.metadata;
  }

  /**
   * Builds a {@link VerificationProof}, validating the merkle root is a
   * non-empty string and the proof list is an array. Returns a {@link Result}
   * rather than throwing.
   */
  static create(input: {
    merkleRoot: string;
    partialProofs: readonly TrusteeProofRecord[];
    metadata?: Readonly<Record<string, unknown>>;
  }): Result<VerificationProof, AppError> {
    if (typeof input.merkleRoot !== "string" || input.merkleRoot.trim().length === 0) {
      return err(new ValidationError("VerificationProof.merkleRoot must be a non-empty string"));
    }
    if (!Array.isArray(input.partialProofs)) {
      return err(new ValidationError("VerificationProof.partialProofs must be an array"));
    }
    return ok(
      new VerificationProof({
        merkleRoot: input.merkleRoot,
        partialProofs: [...input.partialProofs],
        metadata: Object.freeze({ ...(input.metadata ?? {}) }),
      }),
    );
  }

  /** Plain serializable projection (the published transcript). */
  toJSON(): {
    merkleRoot: string;
    partialProofs: readonly TrusteeProofRecord[];
    metadata: Readonly<Record<string, unknown>>;
  } {
    return {
      merkleRoot: this.props.merkleRoot,
      partialProofs: this.props.partialProofs,
      metadata: this.props.metadata,
    };
  }
}
