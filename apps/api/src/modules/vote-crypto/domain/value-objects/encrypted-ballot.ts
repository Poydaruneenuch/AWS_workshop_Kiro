/**
 * EncryptedBallot — the serialized ElGamal ciphertexts for one voter's pair of
 * ballots: the single GOVERNOR ballot plus the per-seat COUNCIL ballots.
 *
 * Each component is a {@link CiphertextHex} (`{ c1, c2 }` compressed-hex point
 * pair) produced client-side by `@election/crypto` — the server never sees
 * plaintext (US-011, P-VC3). The value object only validates SHAPE; cryptographic
 * well-formedness (on-curve / proof) is the {@link BallotEncryptionVerifier}'s job.
 *
 * Pure TypeScript — no framework / IO imports.
 */
import type { CiphertextHex } from "@election/crypto";

import { ValueObject } from "../../../../core/domain";
import { Result, ok, err } from "../../../../core/domain";
import { ValidationError, AppError } from "../../../../core/domain";

/**
 * The GOVERNOR component. Legacy ballots carry a SINGLE candidate-derived
 * ciphertext; MJ-3 indicator-vector ballots (task 5.3) carry an ARRAY — one 0/1
 * ciphertext per governor candidate slot. Both are accepted (additive).
 */
export type GovernorCiphertext = CiphertextHex | readonly CiphertextHex[];

type EncryptedBallotProps = {
  /** Ciphertext(s) for the GOVERNOR ballot (single legacy pick, or indicator vector). */
  readonly governor: GovernorCiphertext;
  /** Ciphertexts for the COUNCIL ballot — one per candidate slot. */
  readonly council: readonly CiphertextHex[];
};

/** Type guard: is `value` a well-shaped {@link CiphertextHex}? */
function isCiphertextHex(value: unknown): value is CiphertextHex {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const c = value as Record<string, unknown>;
  return typeof c.c1 === "string" && c.c1.length > 0 && typeof c.c2 === "string" && c.c2.length > 0;
}

/** Deep-clones a {@link CiphertextHex} (defensive copy). */
function cloneCiphertext(c: CiphertextHex): CiphertextHex {
  return { c1: c.c1, c2: c.c2 };
}

/** Validates a {@link GovernorCiphertext} (single or indicator-vector array). */
function isGovernorCiphertext(value: unknown): value is GovernorCiphertext {
  if (Array.isArray(value)) {
    return value.every(isCiphertextHex);
  }
  return isCiphertextHex(value);
}

/** Clones a {@link GovernorCiphertext}, preserving its single-vs-array shape. */
function cloneGovernor(value: GovernorCiphertext): GovernorCiphertext {
  return Array.isArray(value) ? value.map(cloneCiphertext) : cloneCiphertext(value as CiphertextHex);
}

/** Immutable wrapper over the serialized ciphertexts of a vote (no plaintext). */
export class EncryptedBallot extends ValueObject<EncryptedBallotProps> {
  private constructor(props: EncryptedBallotProps) {
    super(props);
  }

  /** Ciphertext(s) for the GOVERNOR ballot (single legacy pick, or indicator vector). */
  get governor(): GovernorCiphertext {
    return this.props.governor;
  }

  /** Ciphertexts for the COUNCIL ballot (one per candidate slot). */
  get council(): readonly CiphertextHex[] {
    return this.props.council;
  }

  /**
   * Validates and wraps the serialized ciphertexts. Returns a {@link Result}:
   * `err(ValidationError)` if the GOVERNOR ciphertext(s) or any COUNCIL
   * ciphertext is structurally malformed. The GOVERNOR component may be a single
   * ciphertext (legacy) or an indicator-vector array (MJ-3). Does NOT check
   * on-curve validity (verifier's job).
   */
  static create(input: { governor: GovernorCiphertext; council: readonly CiphertextHex[] }): Result<EncryptedBallot, AppError> {
    if (!isGovernorCiphertext(input.governor)) {
      return err(new ValidationError("EncryptedBallot.governor must be a { c1, c2 } hex ciphertext or an array of them"));
    }
    if (!Array.isArray(input.council) || !input.council.every(isCiphertextHex)) {
      return err(new ValidationError("EncryptedBallot.council must be an array of { c1, c2 } hex ciphertexts"));
    }
    return ok(
      new EncryptedBallot({
        governor: cloneGovernor(input.governor),
        council: input.council.map(cloneCiphertext),
      }),
    );
  }

  /** Plain serializable projection (the persisted `ciphertext` JSON). */
  toJSON(): { governor: GovernorCiphertext; council: CiphertextHex[] } {
    return {
      governor: cloneGovernor(this.props.governor),
      council: this.props.council.map(cloneCiphertext),
    };
  }
}
