/**
 * Clock port — injectable time source (so domain/application stay deterministic
 * and testable). Implemented by a system clock adapter in infrastructure.
 * Pure TypeScript — no framework / IO imports.
 */

/** Time source contract. */
export interface Clock {
  /** Current time as a `Date`. */
  now(): Date;
  /** Current time as epoch milliseconds. */
  nowMs(): number;
  /** Current time as an ISO-8601 string. */
  nowIso(): string;
}
