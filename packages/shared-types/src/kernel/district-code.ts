/**
 * DistrictCode — value type for a Bangkok (กทม.) election district code.
 *
 * Shared kernel (data-model.md District.code, e.g. "BKK-01"). Branded string so
 * a raw `string` cannot be passed where a validated district code is expected.
 * Pure TypeScript — self-contained, no framework / IO imports.
 */

/** Branded, validated district code (`BKK-NN`). */
export type DistrictCode = string & { readonly __brand: "DistrictCode" };

/** Canonical district-code format: `BKK-` followed by two digits. */
export const DISTRICT_CODE_PATTERN = /^BKK-\d{2}$/;

/** Type guard: does the value match the district-code format? */
export function isDistrictCode(value: unknown): value is DistrictCode {
  return typeof value === "string" && DISTRICT_CODE_PATTERN.test(value);
}

/** Parses a string into a {@link DistrictCode}, or returns `undefined` if invalid. */
export function toDistrictCode(value: string): DistrictCode | undefined {
  return isDistrictCode(value) ? value : undefined;
}

/**
 * Asserts and brands a district code. Throws a `RangeError` for invalid input.
 * (shared-types stays dependency-free; domain code should prefer `toDistrictCode`
 * with a `Result`.)
 */
export function assertDistrictCode(value: string): DistrictCode {
  if (!isDistrictCode(value)) {
    throw new RangeError(`Invalid DistrictCode: "${value}" (expected BKK-NN)`);
  }
  return value;
}
