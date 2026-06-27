/**
 * BallotProof — the serialized disjunctive Chaum-Pedersen NIZKs that prove each
 * ciphertext in an {@link EncryptedBallot} encodes an allowed value (well-formed
 * ballot), without revealing the value (US-011, P-VC4).
 *
 * One {@link DisjunctiveProofJson} for the GOVERNOR ballot, plus one per COUNCIL
 * ciphertext. The value object only validates SHAPE; the relation is checked by
 * {@link BallotEncryptionVerifier}.
 *
 * Pure TypeScript — no framework / IO imports.
 */
import type { DisjunctiveProofJson } from "@election/crypto";

import { ValueObject } from "../../../../core/domain";
import { Result, ok, err } from "../../../../core/domain";
import { ValidationError, AppError } from "../../../../core/domain";

/**
 * The GOVERNOR proof. Legacy ballots carry a SINGLE disjunctive proof; MJ-3
 * indicator-vector ballots (task 5.3) carry an ARRAY — one proof per governor
 * candidate slot, aligned with the ciphertext vector. Both are accepted.
 */
export type GovernorProof = DisjunctiveProofJson | readonly DisjunctiveProofJson[];

type BallotProofProps = {
  /** Proof(s) for the GOVERNOR ciphertext (single legacy, or indicator vector). */
  readonly governor: GovernorProof;
  /** Proofs for the COUNCIL ciphertexts (aligned by index). */
  readonly council: readonly DisjunctiveProofJson[];
};

/** Type guard: is `value` a well-shaped {@link DisjunctiveProofJson}? */
function isProofJson(value: unknown): value is DisjunctiveProofJson {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const p = value as Record<string, unknown>;
  return (
    Array.isArray(p.challenges) &&
    Array.isArray(p.responses) &&
    p.challenges.length > 0 &&
    p.challenges.length === p.responses.length &&
    p.challenges.every((c) => typeof c === "string") &&
    p.responses.every((r) => typeof r === "string")
  );
}

function cloneProof(p: DisjunctiveProofJson): DisjunctiveProofJson {
  return { challenges: [...p.challenges], responses: [...p.responses] };
}

/** Validates a {@link GovernorProof} (single or indicator-vector array). */
function isGovernorProof(value: unknown): value is GovernorProof {
  if (Array.isArray(value)) {
    return value.every(isProofJson);
  }
  return isProofJson(value);
}

/** Clones a {@link GovernorProof}, preserving its single-vs-array shape. */
function cloneGovernorProof(value: GovernorProof): GovernorProof {
  return Array.isArray(value)
    ? value.map(cloneProof)
    : cloneProof(value as DisjunctiveProofJson);
}

/** Immutable wrapper over the serialized ballot proofs (well-formedness NIZKs). */
export class BallotProof extends ValueObject<BallotProofProps> {
  private constructor(props: BallotProofProps) {
    super(props);
  }

  /** Proof(s) for the GOVERNOR ciphertext (single legacy, or indicator vector). */
  get governor(): GovernorProof {
    return this.props.governor;
  }

  /** Proofs for the COUNCIL ciphertexts (aligned by index). */
  get council(): readonly DisjunctiveProofJson[] {
    return this.props.council;
  }

  /**
   * Validates and wraps the serialized proofs. Returns a {@link Result}:
   * `err(ValidationError)` if the GOVERNOR proof(s) or any COUNCIL proof is
   * structurally malformed. The GOVERNOR component may be a single proof
   * (legacy) or an indicator-vector array (MJ-3). Does NOT verify the relation
   * (verifier's job).
   */
  static create(input: { governor: GovernorProof; council: readonly DisjunctiveProofJson[] }): Result<BallotProof, AppError> {
    if (!isGovernorProof(input.governor)) {
      return err(new ValidationError("BallotProof.governor must be a { challenges, responses } proof or an array of them"));
    }
    if (!Array.isArray(input.council) || !input.council.every(isProofJson)) {
      return err(new ValidationError("BallotProof.council must be an array of { challenges, responses } proofs"));
    }
    return ok(
      new BallotProof({
        governor: cloneGovernorProof(input.governor),
        council: input.council.map(cloneProof),
      }),
    );
  }

  /** Plain serializable projection (the persisted `proof` JSON). */
  toJSON(): { governor: GovernorProof; council: DisjunctiveProofJson[] } {
    return {
      governor: cloneGovernorProof(this.props.governor),
      council: this.props.council.map(cloneProof),
    };
  }
}
