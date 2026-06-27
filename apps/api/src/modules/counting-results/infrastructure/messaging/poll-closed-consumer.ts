/**
 * PollClosedConsumer — idempotent consumer of election-admin's
 * `admin.poll.closed` domain event (US-013.1 / decision D3-4). Subscribes on the
 * foundation {@link EventBus} and transitions the election's {@link TallySession}
 * to READY so trustees can begin submitting decryption key shares — but ONLY
 * once the poll has actually closed (no-decrypt-before-close).
 *
 * Flow (fail-closed, re-delivery safe):
 *   1. read `electionId` from the event payload (fallback: envelope metadata); a
 *      missing id is a safe no-op (logged);
 *   2. read the threshold key params (`k`/`n`) via
 *      {@link ElectionKeyLifecyclePort.getThresholdKey}; if NO key exists yet,
 *      log + no-op (fail-closed — a session cannot be created without `k`/`n`).
 *      The event is NOT marked processed, so a later redelivery (after the key
 *      is generated) can still act;
 *   3. IDEMPOTENT: if a session already exists for the election
 *      ({@link TallyResultRepository.loadSession}), no-op (at-least-once
 *      redelivery safe);
 *   4. otherwise create a READY {@link TallySession} (`TallySession.ready`) and
 *      persist it via {@link TallyResultRepository.saveSession}.
 *
 * A {@link ProcessedEventRegistry} dedupes by `eventId` (defence in depth on top
 * of the durable `loadSession` idempotency — mirrors voter-registration's
 * `VoteSubmittedEventHandler`). Handler errors are logged and swallowed so one
 * bad event never blocks the bus. Framework/IO is allowed here (infrastructure);
 * the domain/application layers stay pure.
 */
import type {
  DomainEventEnvelope,
  EventBus,
  Clock,
  Subscription,
} from "@election/shared-types";

import {
  InMemoryProcessedEventRegistry,
  type ProcessedEventRegistry,
} from "../../../../core/infrastructure/messaging";
import { TallySession, Threshold } from "../../domain";
import type {
  ElectionKeyLifecyclePort,
  TallyResultRepository,
} from "../../application/ports";

/** Canonical event name for an election poll closing (election-admin). */
export const POLL_CLOSED_EVENT = "admin.poll.closed";

/** Minimal structured-logging surface (foundation Pino logger satisfies it). */
export interface PollClosedConsumerLogger {
  info(message: string, context?: Record<string, unknown>): void;
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}

/** Defensive view of the `admin.poll.closed` payload. */
interface PollClosedPayload {
  readonly electionId?: string;
  readonly closeAt?: string;
}

/** Construction dependencies for {@link PollClosedConsumer}. */
export interface PollClosedConsumerDeps {
  /** Foundation in-process EventBus. */
  readonly eventBus: EventBus;
  /** Read access to the election's threshold key (`k`/`n`). */
  readonly keyLifecycle: ElectionKeyLifecyclePort;
  /** Tally session + results store. */
  readonly repository: TallyResultRepository;
  /** Clock supplying the session's `createdAt`. */
  readonly clock: Clock;
  /** Dedupe store keyed by eventId (defaults to in-memory, per-process). */
  readonly processed?: ProcessedEventRegistry;
  /** Optional structured logger. */
  readonly logger?: PollClosedConsumerLogger;
}

export class PollClosedConsumer {
  private readonly eventBus: EventBus;
  private readonly keyLifecycle: ElectionKeyLifecyclePort;
  private readonly repository: TallyResultRepository;
  private readonly clock: Clock;
  private readonly processed: ProcessedEventRegistry;
  private readonly logger?: PollClosedConsumerLogger;

  private subscription: Subscription | undefined;

  constructor(deps: PollClosedConsumerDeps) {
    this.eventBus = deps.eventBus;
    this.keyLifecycle = deps.keyLifecycle;
    this.repository = deps.repository;
    this.clock = deps.clock;
    this.processed = deps.processed ?? new InMemoryProcessedEventRegistry();
    this.logger = deps.logger;
  }

  /**
   * Subscribes to `admin.poll.closed`. Idempotent — a second call without
   * {@link stop} is ignored.
   */
  start(): void {
    if (this.subscription !== undefined) {
      return;
    }
    this.subscription = this.eventBus.subscribe<PollClosedPayload>(
      POLL_CLOSED_EVENT,
      async (event) => {
        await this.handle(event);
      },
    );
  }

  /** Unsubscribes. Safe to call multiple times. */
  stop(): void {
    this.subscription?.unsubscribe();
    this.subscription = undefined;
  }

  /** Nest lifecycle hook — begin consuming when the module boots. */
  onModuleInit(): void {
    this.start();
  }

  /** Nest lifecycle hook — stop consuming on shutdown. */
  onModuleDestroy(): void {
    this.stop();
  }

  /**
   * Handles one delivery. Exposed for tests; the bus calls it internally.
   * Returns `true` only when this delivery created a new READY session.
   */
  async handle(event: DomainEventEnvelope<PollClosedPayload>): Promise<boolean> {
    const electionId = this.readElectionId(event);
    if (!electionId) {
      this.logger?.warn("poll-closed: event without electionId; skipping", {
        eventId: event.eventId,
      });
      return false;
    }

    try {
      if (await this.processed.has(event.eventId)) {
        // Already handled this delivery (at-least-once redelivery) — no-op.
        return false;
      }

      // Fail-closed: a session needs the k/n threshold params. If no key has
      // been generated yet, no-op WITHOUT marking processed so a later delivery
      // (after key generation) can still create the session.
      const key = await this.keyLifecycle.getThresholdKey(electionId);
      if (key === null) {
        this.logger?.info(
          "poll-closed: no threshold key yet; deferring tally-session creation (no-op)",
          { eventId: event.eventId, electionId },
        );
        return false;
      }

      // Idempotent: a session already exists for this election — re-delivery
      // safe (do not recreate / regress it).
      const existing = await this.repository.loadSession(electionId);
      if (existing !== null) {
        await this.processed.add(event.eventId);
        this.logger?.info("poll-closed: tally session already exists; skipping", {
          eventId: event.eventId,
          electionId,
        });
        return false;
      }

      const threshold = Threshold.create(key.threshold, key.trusteeCount);
      if (threshold.isErr()) {
        this.logger?.error("poll-closed: invalid threshold params; skipping", {
          eventId: event.eventId,
          electionId,
          error: threshold.unwrapErr().message,
        });
        return false;
      }

      const session = TallySession.ready({
        id: electionId,
        electionId,
        threshold: threshold.unwrap(),
        createdAt: this.clock.now(),
      });
      await this.repository.saveSession(session);
      await this.processed.add(event.eventId);

      this.logger?.info("poll-closed: tally session set READY", {
        eventId: event.eventId,
        electionId,
      });
      return true;
    } catch (cause) {
      this.logger?.error("poll-closed: handler error", {
        eventId: event.eventId,
        error: cause instanceof Error ? cause.message : String(cause),
      });
      return false;
    }
  }

  /** Reads `electionId` from the payload, falling back to envelope metadata. */
  private readElectionId(
    event: DomainEventEnvelope<PollClosedPayload>,
  ): string | undefined {
    const fromPayload = (event.payload as Record<string, unknown> | undefined)?.electionId;
    if (typeof fromPayload === "string" && fromPayload.length > 0) {
      return fromPayload;
    }
    const fromMeta = event.metadata?.electionId;
    return typeof fromMeta === "string" && fromMeta.length > 0 ? fromMeta : undefined;
  }
}
