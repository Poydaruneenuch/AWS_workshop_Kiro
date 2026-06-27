/**
 * VoteToken — opaque, anonymous, random handle for one encrypted vote.
 *
 * It is the ONLY locator stored alongside a ciphertext and the ONLY field
 * carried by the `crypto.vote.submitted` event. It is random and opaque: it is
 * NOT derived from the voter's identity, ballot session, or choices, which is
 * what preserves unlinkability (US-012.1 / P-VC1). It also acts as the
 * idempotency key for a submission (data-model.md — unique(voteToken)).
 *
 * Pure TypeScript. Uses `node:crypto` for randomness — permitted in the domain
 * by the ESLint boundaries (no framework / ORM / network imports). Mirrors
 * ballot-voting's TrackingIdentifier.
 */
import { randomBytes } from "node:crypto";

import { ValueObject } from "../../../../core/domain";
import { Result, ok, err } from "../../../../core/domain";
import { ValidationError, AppError } from "../../../../core/domain";

type VoteTokenProps = {
  readonly value: string;
};

/** Number of random bytes backing a generated vote token (→ 32 hex chars). */
const VOTE_TOKEN_BYTES = 16;

/** Immutable, opaque, anonymous vote token. */
export class VoteToken extends ValueObject<VoteTokenProps> {
  private constructor(props: VoteTokenProps) {
    super(props);
  }

  /** The opaque token string. */
  get value(): string {
    return this.props.value;
  }

  /** Generates a fresh, random, opaque vote token (no identity input). */
  static generate(): VoteToken {
    return new VoteToken({ value: randomBytes(VOTE_TOKEN_BYTES).toString("hex") });
  }

  /**
   * Rebuilds a {@link VoteToken} from a persisted/opaque string, validating it
   * is non-empty. Returns a {@link Result} rather than throwing.
   */
  static create(value: string): Result<VoteToken, AppError> {
    if (typeof value !== "string" || value.trim().length === 0) {
      return err(new ValidationError("VoteToken must be a non-empty string"));
    }
    return ok(new VoteToken({ value: value.trim() }));
  }

  override toString(): string {
    return this.props.value;
  }
}
