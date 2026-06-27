/**
 * Threshold — the `k`-of-`n` reconstruction parameters of a {@link TallySession}.
 *
 * `k` is the minimum number of trustee partial decryptions required to recover
 * a tally (the secret-sharing threshold); `n` is the total number of trustees.
 * The invariant `1 <= k <= n` is enforced at construction — a threshold of `0`
 * would allow decryption with no shares, and `k > n` could never be met
 * (US-013.3 / P-CR1).
 *
 * Immutable. Pure TypeScript — no framework / IO imports.
 */
import { ValueObject } from "../../../../core/domain";
import { Result, ok, err } from "../../../../core/domain";
import { ValidationError, AppError } from "../../../../core/domain";

type ThresholdProps = {
  readonly k: number;
  readonly n: number;
};

/** Immutable `k`-of-`n` threshold parameters. */
export class Threshold extends ValueObject<ThresholdProps> {
  private constructor(props: ThresholdProps) {
    super(props);
  }

  /** Minimum number of partial decryptions required (the secret-sharing threshold). */
  get k(): number {
    return this.props.k;
  }

  /** Total number of trustees (shares). */
  get n(): number {
    return this.props.n;
  }

  /**
   * Builds a {@link Threshold}, validating `k` and `n` are integers with
   * `1 <= k <= n`. Returns a {@link Result} rather than throwing.
   */
  static create(k: number, n: number): Result<Threshold, AppError> {
    if (!Number.isInteger(k) || !Number.isInteger(n)) {
      return err(new ValidationError("Threshold k and n must be integers"));
    }
    if (k < 1) {
      return err(new ValidationError(`Threshold k must be >= 1, got ${k}`));
    }
    if (n < 1) {
      return err(new ValidationError(`Threshold n must be >= 1, got ${n}`));
    }
    if (k > n) {
      return err(new ValidationError(`Threshold k (${k}) must not exceed n (${n})`));
    }
    return ok(new Threshold({ k, n }));
  }

  /** Whether `collected` partial decryptions meet (or exceed) the threshold `k`. */
  isMetBy(collected: number): boolean {
    return Number.isInteger(collected) && collected >= this.props.k;
  }

  override toString(): string {
    return `${this.props.k}-of-${this.props.n}`;
  }
}
