/**
 * ReconciliationScheduler — infrastructure adapter that periodically triggers
 * the {@link ReconcilePendingVotes} use case (US-004, decision D3-5).
 *
 * ## Responsibility
 * Programs a recurring timer that, on each tick, asks the wired
 * {@link ReconcileTrigger} to reconcile pending vote casts against central
 * polling. The use case is itself idempotent (correctness.md P-VR2), so the
 * scheduler is "only a trigger" — a missed or duplicate run can never corrupt
 * state; it merely changes when reconciliation happens.
 *
 * ## Single-run across instances (Redis leader-lock, design Risk #2)
 * In a multi-instance modular monolith every instance arms its own interval, so
 * a tick must run on **at most one** instance globally. Before each run the
 * adapter performs `SET {lockKey} {token} PX {ttl} NX` against the foundation
 * Redis (ioredis) client — only the instance that acquires the lock reconciles;
 * the others observe a miss and stand down. The lock is released after the run
 * via a compare-and-delete (so a slow run cannot delete a lock a later holder
 * acquired), and its TTL bounds the critical section so a crashed holder
 * self-heals. This mirrors election-admin's `NestSchedulerAdapter` leader-lock.
 *
 * A Redis failure during acquisition is treated as "not acquired" so a
 * coordination outage can never cause duplicate concurrent runs. Handler errors
 * are logged and swallowed (the use case is idempotent and retried next tick).
 *
 * Framework/IO is allowed here (infrastructure layer); the domain/application
 * layers stay pure and depend only on {@link ReconcilePendingVotes}.
 */
import type { Redis } from "ioredis";
import { randomUUID } from "node:crypto";

/** Default interval between reconciliation runs (ms). */
export const DEFAULT_RECONCILE_INTERVAL_MS = 60_000;

/** Default leader-lock TTL (ms) — bounds one run's critical section. */
export const DEFAULT_RECONCILE_LOCK_TTL_MS = 55_000;

/** Default Redis leader-lock key (data-model.md → `vr:reconcile:leader`). */
export const DEFAULT_RECONCILE_LOCK_KEY = "vr:reconcile:leader";

/**
 * Compare-and-delete: release the lock only if we still hold it (token match).
 * KEYS[1] = lock key, ARGV[1] = our token.
 */
const RELEASE_LUA = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
else
  return 0
end
`;

/**
 * Trigger the scheduler invokes each tick. Wired at the composition root to the
 * {@link ReconcilePendingVotes} use case (kept as a thin interface so the
 * adapter never imports the use case directly — Clean Architecture).
 */
export interface ReconcileTrigger {
  /** Runs one reconciliation pass over all pending vote casts. */
  reconcile(): Promise<void>;
}

/** Minimal structured-logging surface (foundation Pino logger satisfies it). */
export interface SchedulerLogger {
  info(message: string, context?: Record<string, unknown>): void;
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}

/** Tuning options for {@link ReconciliationScheduler}. */
export interface ReconciliationSchedulerOptions {
  /** Interval between runs in ms (default 60_000). */
  readonly intervalMs?: number;
  /** Leader-lock TTL in ms (default 55_000). */
  readonly lockTtlMs?: number;
  /** Redis leader-lock key (default `vr:reconcile:leader`). */
  readonly lockKey?: string;
  /** Run an immediate reconciliation pass on {@link start} (default false). */
  readonly runOnStart?: boolean;
}

/** Construction dependencies for {@link ReconciliationScheduler}. */
export interface ReconciliationSchedulerDeps {
  /** Foundation Redis (ioredis) client used for the leader-lock. */
  readonly redis: Redis;
  /** Trigger wired to the ReconcilePendingVotes use case. */
  readonly trigger: ReconcileTrigger;
  /** Optional structured logger. */
  readonly logger?: SchedulerLogger;
  /** Optional tuning. */
  readonly options?: ReconciliationSchedulerOptions;
}

export class ReconciliationScheduler {
  private readonly redis: Redis;
  private readonly trigger: ReconcileTrigger;
  private readonly logger?: SchedulerLogger;
  private readonly intervalMs: number;
  private readonly lockTtlMs: number;
  private readonly lockKey: string;
  private readonly runOnStart: boolean;

  private timer: ReturnType<typeof setInterval> | undefined;
  /** Guards against overlapping ticks within a single instance. */
  private running = false;

  constructor(deps: ReconciliationSchedulerDeps) {
    this.redis = deps.redis;
    this.trigger = deps.trigger;
    this.logger = deps.logger;
    this.intervalMs = deps.options?.intervalMs ?? DEFAULT_RECONCILE_INTERVAL_MS;
    this.lockTtlMs = deps.options?.lockTtlMs ?? DEFAULT_RECONCILE_LOCK_TTL_MS;
    this.lockKey = deps.options?.lockKey ?? DEFAULT_RECONCILE_LOCK_KEY;
    this.runOnStart = deps.options?.runOnStart ?? false;
  }

  /**
   * Starts the recurring timer. Idempotent — a second call without {@link stop}
   * is ignored. When `runOnStart` is set, fires one pass immediately.
   */
  start(): void {
    if (this.timer !== undefined) {
      return;
    }
    this.timer = setInterval(() => {
      void this.tick();
    }, this.intervalMs);
    // Don't keep the event loop alive solely for reconciliation.
    this.timer.unref?.();

    if (this.runOnStart) {
      void this.tick();
    }
  }

  /** Stops the recurring timer. Safe to call multiple times. */
  stop(): void {
    if (this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  /** Nest lifecycle hook — begin scheduling when the module boots. */
  onModuleInit(): void {
    this.start();
  }

  /** Nest lifecycle hook — stop scheduling on shutdown. */
  onModuleDestroy(): void {
    this.stop();
  }

  /**
   * Runs a single reconciliation pass guarded by the cross-instance leader-lock.
   * Exposed for tests / manual invocation; the timer calls it internally.
   * Returns `true` when this instance acquired the lock and ran the trigger.
   */
  async tick(): Promise<boolean> {
    if (this.running) {
      // A previous tick on this instance is still in flight — skip.
      return false;
    }
    this.running = true;

    const token = randomUUID();
    const acquired = await this.acquireLock(token);
    if (!acquired) {
      this.running = false;
      this.logger?.info("reconcile: tick skipped (lock not acquired)");
      return false;
    }

    try {
      await this.trigger.reconcile();
      this.logger?.info("reconcile: pass completed");
      return true;
    } catch (cause) {
      this.logger?.error("reconcile: pass failed", {
        error: cause instanceof Error ? cause.message : String(cause),
      });
      return false;
    } finally {
      await this.releaseLock(token);
      this.running = false;
    }
  }

  /**
   * Acquires the cross-instance leader-lock via `SET NX PX`. Returns `true` only
   * for the single instance that wins the race. A Redis failure is treated as
   * "not acquired" so a coordination outage cannot cause duplicate runs.
   */
  private async acquireLock(token: string): Promise<boolean> {
    try {
      const result = await this.redis.set(
        this.lockKey,
        token,
        "PX",
        this.lockTtlMs,
        "NX",
      );
      return result === "OK";
    } catch (cause) {
      this.logger?.error("reconcile: leader-lock acquisition failed", {
        error: cause instanceof Error ? cause.message : String(cause),
      });
      return false;
    }
  }

  /** Releases the lock iff this instance still holds it (compare-and-delete). */
  private async releaseLock(token: string): Promise<void> {
    try {
      await this.redis.eval(RELEASE_LUA, 1, this.lockKey, token);
    } catch (cause) {
      // Lock will expire on its own via TTL; log and move on.
      this.logger?.warn("reconcile: leader-lock release failed", {
        error: cause instanceof Error ? cause.message : String(cause),
      });
    }
  }
}
