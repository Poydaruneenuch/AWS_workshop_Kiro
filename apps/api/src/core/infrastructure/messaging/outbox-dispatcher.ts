/**
 * OutboxDispatcher — background outbox poller
 * (core/infrastructure/messaging, task 7.3).
 *
 * Periodically drains pending `OutboxEvent` rows: fetch `publishedAt IS NULL`
 * (ordered by `createdAt`), publish each through the {@link EventBus}, then mark
 * it published. Publishing happens *before* the mark, so a failure (publish
 * throws, process crashes, etc.) leaves the row pending and the next poll
 * retries it — **at-least-once** delivery. Consumers must therefore be
 * idempotent (see {@link makeIdempotentHandler}).
 *
 * The drain itself lives in the framework-free {@link drainOutbox}; this class is
 * the NestJS adapter that wires it to the Prisma store + EventBus and owns the
 * polling lifecycle. `dispatchPending()` runs exactly one drain pass and is the
 * seam used by unit / integration tests.
 *
 * Framework/IO is allowed here.
 */
import {
  Inject,
  Injectable,
  Optional,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from "@nestjs/common";
import type { EventBus, Logger } from "@election/shared-types";

import { LOGGER } from "../logging/logging.tokens";
import {
  drainOutbox,
  type DrainResult,
  type OutboxPublisher,
  type OutboxRecord,
  type OutboxStore,
} from "./outbox-dispatch";
import { EVENT_BUS, OUTBOX_DISPATCHER_OPTIONS, OUTBOX_STORE } from "./messaging.tokens";
import { recordToEnvelope } from "./outbox-mapping";

/** Tuning for the background poller. */
export interface OutboxDispatcherOptions {
  /** Poll interval in ms (default 1000). */
  readonly pollIntervalMs?: number;
  /** Max rows dispatched per poll (default 100). */
  readonly batchSize?: number;
  /** Start polling automatically on application bootstrap (default true). */
  readonly autoStart?: boolean;
}

/** Default poller tuning. */
export const DEFAULT_OUTBOX_DISPATCHER_OPTIONS: Required<OutboxDispatcherOptions> =
  {
    pollIntervalMs: 1000,
    batchSize: 100,
    autoStart: true,
  };

@Injectable()
export class OutboxDispatcher
  implements OnApplicationBootstrap, OnModuleDestroy, OutboxPublisher
{
  private readonly options: Required<OutboxDispatcherOptions>;
  private timer: ReturnType<typeof setInterval> | undefined;
  private draining = false;

  constructor(
    @Inject(OUTBOX_STORE) private readonly store: OutboxStore,
    @Inject(EVENT_BUS) private readonly eventBus: EventBus,
    @Optional() @Inject(LOGGER) private readonly logger?: Logger,
    @Optional()
    @Inject(OUTBOX_DISPATCHER_OPTIONS)
    options?: OutboxDispatcherOptions,
  ) {
    this.options = { ...DEFAULT_OUTBOX_DISPATCHER_OPTIONS, ...(options ?? {}) };
  }

  /** {@link OutboxPublisher}: reconstruct the envelope and publish it. */
  async publish(record: OutboxRecord): Promise<void> {
    await this.eventBus.publish(recordToEnvelope(record));
  }

  /**
   * Runs a single drain pass. Re-entrancy is guarded so overlapping polls (or a
   * manual call during a poll) do not double-scan. Returns the drain outcome.
   */
  async dispatchPending(): Promise<DrainResult> {
    if (this.draining) {
      return { scanned: 0, dispatched: 0, failed: 0 };
    }
    this.draining = true;
    try {
      return await drainOutbox(this.store, this, {
        batchSize: this.options.batchSize,
        logger: this.logger
          ? {
              warn: (m, c) => this.logger?.warn(m, c),
              error: (m, c) => this.logger?.error(m, c),
            }
          : undefined,
      });
    } finally {
      this.draining = false;
    }
  }

  /** Starts the polling loop (idempotent). */
  start(): void {
    if (this.timer) {
      return;
    }
    this.timer = setInterval(() => {
      void this.dispatchPending().catch((error: unknown) => {
        this.logger?.error("outbox poll failed", {
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }, this.options.pollIntervalMs);
    // Do not keep the event loop alive solely for polling.
    this.timer.unref?.();
  }

  /** Stops the polling loop (idempotent). */
  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  onApplicationBootstrap(): void {
    if (this.options.autoStart) {
      this.start();
    }
  }

  onModuleDestroy(): void {
    this.stop();
  }
}
