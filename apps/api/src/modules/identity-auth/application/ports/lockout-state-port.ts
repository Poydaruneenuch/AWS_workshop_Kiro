/**
 * LockoutStatePort — unit-local application port for the per-subject OTP
 * lockout counter and lock window.
 *
 * Backed in production by Redis (atomic INCR + TTL = lock duration, sliding;
 * components.md / data-model.md). The pure {@link LockoutPolicy} domain service
 * decides *whether* to lock from a {@link LockoutSnapshot}; this port persists
 * the accumulated failure count and the resulting lock window.
 *
 * Pure TypeScript — no framework / IO imports.
 */

/** A point-in-time view of a subject's lockout state. */
export interface LockoutSnapshot {
  /** Accumulated failed-OTP-attempt count for the subject. */
  readonly attemptCount: number;
  /** When the lock lifts (ISO-8601), or `null` when not locked. */
  readonly lockedUntil: string | null;
}

/**
 * Per-subject lockout state: read the current snapshot, increment the failure
 * count, or persist a lock window.
 */
export interface LockoutStatePort {
  /** Returns the current snapshot for `subject` (zeroed when none exists). */
  read(subject: string): Promise<LockoutSnapshot>;

  /**
   * Atomically increments the failed-attempt counter for `subject` and returns
   * the updated snapshot.
   */
  increment(subject: string): Promise<LockoutSnapshot>;

  /**
   * Persists a lock for `subject` until `lockedUntil` (ISO-8601). Idempotent:
   * locking an already-locked subject MUST NOT relax the existing window
   * earlier (monotonic, correctness.md P-IA1).
   */
  lock(subject: string, lockedUntil: string): Promise<void>;
}
