/**
 * MerkleRootVo — a published Merkle root (lowercase-hex SHA-256) over the
 * encrypted-vote log's leaf hashes. Snapshotted by `LogCheckpoint` and used to
 * verify inclusion of a single vote (US-011.3 / US-015 foundation).
 *
 * Pure TypeScript — no framework / IO imports.
 */
import { ValueObject } from "../../../../core/domain";
import { Result, ok, err } from "../../../../core/domain";
import { ValidationError, AppError } from "../../../../core/domain";

type MerkleRootProps = {
  readonly value: string;
};

/** A 32-byte SHA-256 root is 64 lowercase-hex characters. */
const HEX_ROOT_PATTERN = /^[0-9a-f]{64}$/;

/** Immutable, hex-encoded Merkle root. */
export class MerkleRootVo extends ValueObject<MerkleRootProps> {
  private constructor(props: MerkleRootProps) {
    super(props);
  }

  /** The lowercase-hex root string. */
  get value(): string {
    return this.props.value;
  }

  /**
   * Validates a lowercase-hex SHA-256 root (64 hex chars). Returns a
   * {@link Result} rather than throwing.
   */
  static create(value: string): Result<MerkleRootVo, AppError> {
    if (typeof value !== "string" || !HEX_ROOT_PATTERN.test(value)) {
      return err(new ValidationError("MerkleRoot must be 64 lowercase-hex characters (SHA-256)"));
    }
    return ok(new MerkleRootVo({ value }));
  }

  override toString(): string {
    return this.props.value;
  }
}
