/**
 * NationalId — value object for a Thai national identification number.
 *
 * PDPA by design (data-model.md, D3-2/D3-7): the raw 13-digit number is accepted
 * only to derive a salted, one-way hash (`nationalIdHash`). The raw value is
 * NEVER stored on the instance — only the hash is retained — so inner layers and
 * caches hold no PII. Two ids built with the same salt and raw value hash
 * identically, enabling upsert/dedupe by `nationalIdHash` (foundation Voter).
 *
 * The hash is an HMAC-SHA256 over the digits keyed by the salt — deterministic
 * and free of any IO. Pure TypeScript — no framework imports; `node:crypto` is a
 * pure, deterministic computation (not banned by the Clean Architecture import
 * boundaries, which forbid only @nestjs/@prisma/client/axios/ioredis).
 */

import { createHmac } from "node:crypto";

import { ValueObject } from "../../../../core/domain";
import { Result, ok, err } from "../../../../core/domain";
import { ValidationError, AppError } from "../../../../core/domain";

/** Thai national id: exactly 13 digits. */
export const NATIONAL_ID_PATTERN = /^\d{13}$/;

type NationalIdProps = {
  /** Salted one-way hash of the raw national id (hex). Never the raw value. */
  readonly hash: string;
};

/** Immutable national id represented solely by its salted hash (PDPA). */
export class NationalId extends ValueObject<NationalIdProps> {
  private constructor(props: NationalIdProps) {
    super(props);
  }

  /** The salted `nationalIdHash` (lowercase hex). */
  get hash(): string {
    return this.props.hash;
  }

  /**
   * Builds a {@link NationalId} from a raw 13-digit number and a non-empty salt,
   * storing only the derived salted hash. Returns a {@link Result} rather than
   * throwing; the raw value is discarded after hashing.
   */
  static create(rawValue: string, salt: string): Result<NationalId, AppError> {
    if (typeof rawValue !== "string" || !NATIONAL_ID_PATTERN.test(rawValue.trim())) {
      return err(new ValidationError("National id must be exactly 13 digits"));
    }
    if (typeof salt !== "string" || salt.length === 0) {
      return err(new ValidationError("National id salt must be a non-empty string"));
    }
    return ok(new NationalId({ hash: NationalId.computeHash(rawValue.trim(), salt) }));
  }

  /** Rebuilds a {@link NationalId} from an already-computed hash (e.g. from persistence). */
  static fromHash(hash: string): Result<NationalId, AppError> {
    if (typeof hash !== "string" || hash.trim().length === 0) {
      return err(new ValidationError("nationalIdHash must be a non-empty string"));
    }
    return ok(new NationalId({ hash: hash.trim() }));
  }

  /** Deterministic salted hash (HMAC-SHA256 keyed by `salt`, lowercase hex). */
  private static computeHash(rawValue: string, salt: string): string {
    return createHmac("sha256", salt).update(rawValue).digest("hex");
  }

  override toString(): string {
    // Never reveals the raw id — only the (already non-reversible) hash.
    return `NationalId(${this.props.hash})`;
  }
}
