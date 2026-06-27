/**
 * DistrictCode — value object for a Bangkok (กทม.) election district code.
 *
 * Wraps the shared-kernel branded `DistrictCode` (`BKK-NN`) with a domain
 * {@link Result}-based constructor (the shared kernel stays dependency-free and
 * only offers throwing/guard helpers). Immutable; structurally compared.
 *
 * Pure TypeScript — no framework / IO imports. Reuses the shared-kernel pattern
 * so the domain and persistence agree on the canonical format.
 */

import { DISTRICT_CODE_PATTERN, type DistrictCode as DistrictCodeBrand } from "@election/shared-types";

import { ValueObject } from "../../../../core/domain";
import { Result, ok, err } from "../../../../core/domain";
import { ValidationError, AppError } from "../../../../core/domain";

type DistrictCodeProps = {
  readonly value: DistrictCodeBrand;
};

/** Immutable, validated Bangkok district code (`BKK-NN`). */
export class DistrictCode extends ValueObject<DistrictCodeProps> {
  private constructor(props: DistrictCodeProps) {
    super(props);
  }

  /** The canonical district code string (`BKK-NN`). */
  get value(): string {
    return this.props.value;
  }

  /**
   * Builds a {@link DistrictCode}, validating the `BKK-NN` format.
   * Returns a {@link Result} rather than throwing.
   */
  static create(value: string): Result<DistrictCode, AppError> {
    if (typeof value !== "string" || !DISTRICT_CODE_PATTERN.test(value.trim())) {
      return err(new ValidationError('DistrictCode must match "BKK-NN" (e.g. BKK-01)'));
    }
    return ok(new DistrictCode({ value: value.trim() as DistrictCodeBrand }));
  }

  override toString(): string {
    return this.props.value;
  }
}
