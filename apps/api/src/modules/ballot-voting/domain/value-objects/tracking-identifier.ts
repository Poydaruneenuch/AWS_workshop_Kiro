/**
 * TrackingIdentifier — opaque, random handle printed on a {@link VotingReceipt}.
 *
 * It is the ONLY thing that links a voter to their receipt for later
 * verification (US-009 / US-015). It carries no ballot content and is not
 * derived from the voter's identity or choices — it is random and opaque,
 * preserving unlinkability and ballot secrecy (P-BV3).
 *
 * Pure TypeScript. Uses `node:crypto` for randomness — permitted in the domain
 * by the ESLint boundaries (no framework / ORM / network imports).
 */

import { randomBytes } from "node:crypto";

import { ValueObject } from "../../../../core/domain";
import { Result, ok, err } from "../../../../core/domain";
import { ValidationError, AppError } from "../../../../core/domain";

type TrackingIdentifierProps = {
  readonly value: string;
};

/** Number of random bytes backing a generated tracking id (→ 32 hex chars). */
const TRACKING_ID_BYTES = 16;

/** Immutable opaque tracking identifier. */
export class TrackingIdentifier extends ValueObject<TrackingIdentifierProps> {
  private constructor(props: TrackingIdentifierProps) {
    super(props);
  }

  /** The opaque tracking string. */
  get value(): string {
    return this.props.value;
  }

  /** Generates a fresh, random, opaque tracking identifier. */
  static generate(): TrackingIdentifier {
    return new TrackingIdentifier({ value: randomBytes(TRACKING_ID_BYTES).toString("hex") });
  }

  /**
   * Rebuilds a {@link TrackingIdentifier} from a persisted/opaque string,
   * validating it is non-empty. Returns a {@link Result} rather than throwing.
   */
  static create(value: string): Result<TrackingIdentifier, AppError> {
    if (typeof value !== "string" || value.trim().length === 0) {
      return err(new ValidationError("TrackingIdentifier must be a non-empty string"));
    }
    return ok(new TrackingIdentifier({ value: value.trim() }));
  }

  override toString(): string {
    return this.props.value;
  }
}
