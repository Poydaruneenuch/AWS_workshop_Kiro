/**
 * NestSchedulerAdapter — infrastructure adapter implementing
 * {@link PollSchedulerPort} (election-admin, task 4.1).
 *
 * ## Responsibility
 * Programs *time-based triggers* that fire the OpenPoll / ClosePoll use cases at
 * the configured `openAt` / `closeAt` instants. Per design decision D3-1 the
 * scheduler is **only a trigger** — the authoritative open/close decision is the
 * on-request time check via the domain `PollWindowPolicy`. A missed/duplicate
 * trigger therefore can never let voting happen outside the window.
 *
 * ## Approach (timer-based, persistence-agnostic registry)
 * Open/close happen once, at a specific instant, so a one-shot `setTimeout` is a
 * better fit than a recurring cron. We deliberately avoid adding `@nestjs/schedule`
 * (it wraps the same `setTimeout` primitive) and instead keep an in-memory
 * registry of timers keyed by `"{electionId}:{action}"`:
 *   - `scheduleOpen` / `scheduleClose` (re)arm a timer for the instant; an
 *     existing timer for the same key is cleared first so `extend` simply
 *     reschedules `close` forward.
 *   - `cancel` clears any pending open/close timers for an election.
 *   - Node's `setTimeout` delay is capped at ~24.8 days (2^31-1 ms); longer
 *     horizons are handled by chaining (re-arming) until the target is reached.
 *
 * ## Idempotency + single-fire across instances (design Risk #1)
 * In a multi-instance modular monolith every instance arms its own timer, so the
 * trigger must fire **at most once** globally:
 *   1. **Local guard** — an in-memory `fired` set keyed by `{electionId}:{action}`
 *      ensures a single instance never fires the same action twice (e.g. across
 *      a reschedule race).
 *   2. **Redis leader-lock** — before invoking the handler the adapter performs
 *      `SET {prefix}:{electionId}:{action} {token} PX {ttl} NX` against the
 *      foundation Redis (ioredis) client. Only the instance that acquires the
 *      lock fires; the others observe a miss and stand down. The lock TTL bounds
 *      the critical section and self-heals if the holder crashes.
 *
 * Handler errors are logged and swallowed (the on-request check remains
 * authoritative, and the use cases are themselves idempotent). Redis errors
 * during lock acquisition are treated as "not acquired" so a coordination
 * outage can never cause a duplicate fire.
 *
 * Framework/IO is allowed here (infrastructure layer); the domain/application
 * layers stay pure and depend only on {@link PollSchedulerPort}.
 */
import type { Redis } from "ioredis";
import { randomUUID } from "node:crypto";

import type { PollSchedulerPort } from "../../application/ports";

/** The two time-based poll actions this adapter triggers. */
export type PollAction = "open" | "close";

/**
 * Handlers the scheduler invokes when a timer fires. Wired at the composition
 * root to the OpenPoll / ClosePoll use cases (kept as a thin interface so the
 * adapter never imports the use cases directly).
 */
export interface PollTriggerHandlers {
  /** Triggers the poll-open flow for `electionId` (OpenPoll use case). */
  openPoll(electionId: string): Promise<void>;
  /** Triggers the poll-close flow for `electionId` (ClosePoll use case). */
  closePoll(electionId: string): Promise<void>;
}

/** Minimal structured-logging surface (foundation Pino logger satisfies it). */
export interface SchedulerLogger {
  info(message: string, context?: Record<string, unknown>): void;
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}

/** Tuning options for {@link NestSchedulerAdapter}. */
export interface NestSchedulerAdapterOptions {
  /** Leader-lock TTL in milliseconds (default 120_000). */
  readonly lockTtlMs?: number;
  /** Redis key prefix for the leader-lock (default `admin:scheduler:lock`). */
  readonly lockKeyPrefix?: string;
  /** Maximum single `setTimeout` delay before chaining (default 2^31-1 ms). */
  readonly maxTimerDelayMs?: number;
}

/** Construction dependencies for {@link NestSchedulerAdapter}. */
export interface NestSchedulerAdapterDeps {
  /** Foundation Redis (ioredis) client used for the leader-lock. */
  readonly redis: Redis;
  /** Trigger handlers wired to the OpenPoll / ClosePoll use cases. */
  readonly handlers: PollTriggerHandlers;
  /** Optional structured logger. */
  readonly logger?: SchedulerLogger;
  /** Optional tuning. */
  readonly options?: NestSchedulerAdapterOptions;
}

/** Largest delay a single Node `setTimeout` accepts (~24.8 days). */
const MAX_SET_TIMEOUT_MS = 2 ** 31 - 1;

/** Records a scheduled timer plus the absolute instant it targets. */
interface TimerEntry {
  handle: NodeJS.Timeout;
  targetMs: number;
}

export class NestSchedulerAdapter implements PollSchedulerPort {
  private readonly redis: Redis;
  private readonly handlers: PollTriggerHandlers;
  private readonly logger?: SchedulerLogger;
  private readonly lockTtlMs: number;
  private readonly lockKeyPrefix: string;
  private readonly maxTimerDelayMs: number;

  /** Pending timers keyed by `"{electionId}:{action}"`. */
  private readonly timers = new Map<string, TimerEntry>();
  /** Actions already fired by *this* instance (local idempotency guard). */
  private readonly fired = new Set<string>();

  constructor(deps: NestSchedulerAdapterDeps) {
    this.redis = deps.redis;
    this.handlers = deps.handlers;
    this.logger = deps.logger;
    this.lockTtlMs = deps.options?.lockTtlMs ?? 120_000;
    this.lockKeyPrefix = deps.options?.lockKeyPrefix ?? "admin:scheduler:lock";
    this.maxTimerDelayMs = deps.options?.maxTimerDelayMs ?? MAX_SET_TIMEOUT_MS;
  }

  /** {@inheritDoc PollSchedulerPort.scheduleOpen} */
  async scheduleOpen(electionId: string, openAt: Date): Promise<void> {
    this.arm(electionId, "open", openAt);
  }

  /** {@inheritDoc PollSchedulerPort.scheduleClose} */
  async scheduleClose(electionId: string, closeAt: Date): Promise<void> {
    this.arm(electionId, "close", closeAt);
  }

  /** {@inheritDoc PollSchedulerPort.cancel} */
  async cancel(electionId: string): Promise<void> {
    for (const action of ["open", "close"] as const) {
      this.clearTimer(this.keyOf(electionId, action));
    }
  }

  /** Clears every pending timer (lifecycle hook for module shutdown). */
  onModuleDestroy(): void {
    for (const key of [...this.timers.keys()]) {
      this.clearTimer(key);
    }
  }

  /** Builds the registry key for an election + action. */
  private keyOf(electionId: string, action: PollAction): string {
    return `${electionId}:${action}`;
  }

  /**
   * (Re)arms the one-shot timer for `action`. Clears any existing timer for the
   * same key first so a reschedule (e.g. `extend` moving `closeAt` forward)
   * replaces the pending trigger. Already-fired actions are not re-armed.
   */
  private arm(electionId: string, action: PollAction, at: Date): void {
    const key = this.keyOf(electionId, action);
    if (this.fired.has(key)) {
      this.logger?.info("scheduler: action already fired; skip rearm", {
        electionId,
        action,
      });
      return;
    }
    this.clearTimer(key);
    this.armTimer(key, electionId, action, at.getTime());
  }

  /**
   * Schedules a timer for the absolute `targetMs`. Delays beyond
   * {@link maxTimerDelayMs} are chained: arm for the max, then re-arm for the
   * remaining horizon when it elapses.
   */
  private armTimer(
    key: string,
    electionId: string,
    action: PollAction,
    targetMs: number,
  ): void {
    const delay = Math.max(0, targetMs - Date.now());

    if (delay > this.maxTimerDelayMs) {
      const handle = setTimeout(() => {
        this.armTimer(key, electionId, action, targetMs);
      }, this.maxTimerDelayMs);
      this.timers.set(key, { handle, targetMs });
      return;
    }

    const handle = setTimeout(() => {
      this.timers.delete(key);
      void this.trigger(electionId, action);
    }, delay);
    this.timers.set(key, { handle, targetMs });
  }

  /** Clears and forgets the timer for `key`, if any. */
  private clearTimer(key: string): void {
    const entry = this.timers.get(key);
    if (entry) {
      clearTimeout(entry.handle);
      this.timers.delete(key);
    }
  }

  /**
   * Fires the action once globally: local idempotency guard → Redis leader-lock
   * → invoke the handler. Errors are isolated (logged, never thrown) because the
   * on-request time check is authoritative and the use cases are idempotent.
   */
  private async trigger(electionId: string, action: PollAction): Promise<void> {
    const key = this.keyOf(electionId, action);
    if (this.fired.has(key)) {
      return;
    }
    this.fired.add(key);

    const acquired = await this.acquireLock(electionId, action);
    if (!acquired) {
      this.logger?.info("scheduler: trigger skipped (lock not acquired)", {
        electionId,
        action,
      });
      return;
    }

    try {
      if (action === "open") {
        await this.handlers.openPoll(electionId);
      } else {
        await this.handlers.closePoll(electionId);
      }
      this.logger?.info("scheduler: poll trigger fired", { electionId, action });
    } catch (cause) {
      this.logger?.error("scheduler: poll trigger handler failed", {
        electionId,
        action,
        error: cause instanceof Error ? cause.message : String(cause),
      });
    }
  }

  /**
   * Acquires the cross-instance leader-lock via `SET NX PX`. Returns `true` only
   * for the single instance that wins the race. A Redis failure is treated as
   * "not acquired" so a coordination outage cannot cause a duplicate fire.
   */
  private async acquireLock(
    electionId: string,
    action: PollAction,
  ): Promise<boolean> {
    const lockKey = `${this.lockKeyPrefix}:${electionId}:${action}`;
    try {
      const result = await this.redis.set(
        lockKey,
        randomUUID(),
        "PX",
        this.lockTtlMs,
        "NX",
      );
      return result === "OK";
    } catch (cause) {
      this.logger?.error("scheduler: leader-lock acquisition failed", {
        electionId,
        action,
        error: cause instanceof Error ? cause.message : String(cause),
      });
      return false;
    }
  }
}
