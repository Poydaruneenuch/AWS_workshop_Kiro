/**
 * RedisLockoutStateAdapter — Redis (ioredis) implementation of
 * {@link LockoutStatePort} (modules/identity-auth/infrastructure).
 *
 * Tracks per-subject OTP failures and the resulting lock window:
 *   - `auth:lockout:{subject}`       → failure counter (INCR), windowed by TTL
 *   - `auth:lockout:{subject}:until` → ISO lock expiry, TTL = time until it lifts
 *
 * `increment` is an atomic `INCR` (the counter value is always consistent), with
 * the failure window anchored on the first failure (`EXPIRE` applied when the
 * count becomes 1) — mirroring the foundation cache-store semantics. `lock`
 * persists `lockedUntil` **monotonically** (correctness.md P-IA1): an existing,
 * later lock window is never relaxed, and the key's TTL is set so the lock
 * auto-clears exactly when it lifts.
 *
 * The pure {@link LockoutPolicy} domain service decides *whether* to lock; this
 * adapter only persists state. Emitting `voter.account.locked` to the EventBus
 * (→ foundation AuditEventSubscriber) is the responsibility of the `VerifyOtp`
 * use case, keeping this port a pure state store.
 *
 * Outbound adapter — IO is allowed here; the domain/application layers stay pure.
 */
import type { Clock } from "@election/shared-types";
import type { Redis } from "ioredis";

import type { LockoutSnapshot, LockoutStatePort } from "../application/ports";

/** Redis key prefix for the per-subject failure counter (data-model.md). */
const LOCKOUT_KEY_PREFIX = "auth:lockout:";

/** Suffix for the companion key holding the active lock window (ISO instant). */
const LOCK_UNTIL_SUFFIX = ":until";

/** Default failure-window length: 15 min (matches the standard lock duration). */
const DEFAULT_WINDOW_SECONDS = 15 * 60;

/** Construction options for {@link RedisLockoutStateAdapter}. */
export interface RedisLockoutStateAdapterOptions {
  /** Override the key prefix (defaults to `auth:lockout:`). */
  readonly keyPrefix?: string;
  /**
   * Failure-counter window in seconds (TTL anchored on the first failure).
   * Defaults to 900s (15 min).
   */
  readonly windowSeconds?: number;
}

export class RedisLockoutStateAdapter implements LockoutStatePort {
  private readonly keyPrefix: string;
  private readonly windowSeconds: number;

  constructor(
    private readonly redis: Redis,
    private readonly clock: Clock,
    options: RedisLockoutStateAdapterOptions = {},
  ) {
    this.keyPrefix = options.keyPrefix ?? LOCKOUT_KEY_PREFIX;
    this.windowSeconds = options.windowSeconds ?? DEFAULT_WINDOW_SECONDS;
  }

  async read(subject: string): Promise<LockoutSnapshot> {
    const [countRaw, until] = await Promise.all([
      this.redis.get(this.counterKey(subject)),
      this.redis.get(this.lockKey(subject)),
    ]);
    return {
      attemptCount: this.parseCount(countRaw),
      lockedUntil: until,
    };
  }

  async increment(subject: string): Promise<LockoutSnapshot> {
    const counterKey = this.counterKey(subject);
    const attemptCount = await this.redis.incr(counterKey);
    // Anchor the failure window on the first failure (atomic INCR + windowed TTL).
    if (attemptCount === 1) {
      await this.redis.expire(counterKey, this.windowSeconds);
    }
    const lockedUntil = await this.redis.get(this.lockKey(subject));
    return { attemptCount, lockedUntil };
  }

  async lock(subject: string, lockedUntil: string): Promise<void> {
    const lockKey = this.lockKey(subject);

    // Monotonic (P-IA1): never relax an existing, later lock window.
    const existing = await this.redis.get(lockKey);
    if (existing !== null && Date.parse(existing) >= Date.parse(lockedUntil)) {
      return;
    }

    // TTL so the lock auto-clears exactly when it lifts; ignore past windows.
    const ttlMs = Date.parse(lockedUntil) - this.clock.nowMs();
    if (ttlMs <= 0) {
      return;
    }
    await this.redis.set(lockKey, lockedUntil, "PX", Math.ceil(ttlMs));
  }

  /** Builds the failure-counter key for `subject`. */
  private counterKey(subject: string): string {
    return `${this.keyPrefix}${subject}`;
  }

  /** Builds the lock-window key for `subject`. */
  private lockKey(subject: string): string {
    return `${this.keyPrefix}${subject}${LOCK_UNTIL_SUFFIX}`;
  }

  /** Parses a stored counter value, treating absent / malformed as zero. */
  private parseCount(raw: string | null): number {
    if (raw === null) {
      return 0;
    }
    const value = Number.parseInt(raw, 10);
    return Number.isNaN(value) ? 0 : value;
  }
}
