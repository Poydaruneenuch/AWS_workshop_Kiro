/**
 * VoteSubmittedEventHandler — idempotent consumer of the `crypto.vote.submitted`
 * domain event (US-003, decision D3-9). Subscribes on the foundation
 * {@link EventBus} and drives the {@link MarkVoteCast} use case so an online
 * vote recorded by vote-crypto is reconciled into this unit's
 * source-of-truth `VoteCastStatus`.
 *
 * ## Idempotency (key = voteToken)
 * The outbox delivers at-least-once, so the same event may arrive more than
 * once. This handler dedupes by the event's **`voteToken`** (the idempotency
 * key per the integration contract) using a {@link ProcessedEventRegistry}
 * (durable Redis-backed in production, in-memory in tests). MarkVoteCast is
 * *also* idempotent on `unique(voterId, electionId)` (P-VR1), so a duplicate can
 * never produce a second recorded cast even if dedupe is bypassed — defence in
 * depth. The token is marked processed only after MarkVoteCast succeeds, so a
 * transient failure is retried on the next delivery rather than dropped.
 *
 * ## No-op safe before vote-crypto exists (forward-compatible, design Risk #2)
 * vote-crypto is not built yet, and the canonical `crypto.vote.submitted`
 * payload (`{ voteToken, occurredAt }`, integration.md) deliberately carries no
 * identity. The handler therefore:
 *   - simply sits subscribed and never fires until vote-crypto publishes;
 *   - reads `voteToken`, `voterId`, `electionId` defensively from the payload
 *     and the envelope metadata;
 *   - treats a missing `voteToken`, or missing `voterId`/`electionId`, as a safe
 *     **no-op** (logged, no MarkVoteCast call) — so it can be wired today and
 *     "light up" once the producer (and an identity-resolution step) lands.
 *
 * Handler errors are logged and swallowed so one bad event never blocks the
 * bus. Framework/IO is allowed here (infrastructure layer); the domain stays
 * pure.
 */
import type {
  DomainEventEnvelope,
  EventBus,
  Subscription,
} from "@election/shared-types";

import type { AppError, Result } from "../../../../core/domain";
import {
  InMemoryProcessedEventRegistry,
  type ProcessedEventRegistry,
} from "../../../../core/infrastructure/messaging";
import { VoteChannel } from "../../domain";
import type {
  MarkVoteCastRequest,
  MarkVoteCastResult,
} from "../../application";

/** Canonical event name for an encrypted-vote submission (integration.md §). */
export const VOTE_SUBMITTED_EVENT = "crypto.vote.submitted";

/**
 * Thin invoker the handler drives — the {@link MarkVoteCast} use case satisfies
 * it exactly. Kept as an interface so the handler never imports the concrete
 * use case (Clean Architecture) and stays unit-testable with a fake.
 */
export interface MarkVoteCastInvoker {
  execute(
    request: MarkVoteCastRequest,
  ): Promise<Result<MarkVoteCastResult, AppError>>;
}

/** Minimal structured-logging surface (foundation Pino logger satisfies it). */
export interface EventHandlerLogger {
  info(message: string, context?: Record<string, unknown>): void;
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}

/** Defensive view of the (forward-compatible) vote-submitted payload. */
interface VoteSubmittedPayload {
  readonly voteToken?: string;
  readonly voterId?: string;
  readonly electionId?: string;
}

/** Construction dependencies for {@link VoteSubmittedEventHandler}. */
export interface VoteSubmittedEventHandlerDeps {
  /** Foundation in-process EventBus. */
  readonly eventBus: EventBus;
  /** The MarkVoteCast use case (or any invoker with the same contract). */
  readonly markVoteCast: MarkVoteCastInvoker;
  /** Dedupe store keyed by voteToken (defaults to in-memory, per-process). */
  readonly processed?: ProcessedEventRegistry;
  /** Optional structured logger. */
  readonly logger?: EventHandlerLogger;
}

export class VoteSubmittedEventHandler {
  private readonly eventBus: EventBus;
  private readonly markVoteCast: MarkVoteCastInvoker;
  private readonly processed: ProcessedEventRegistry;
  private readonly logger?: EventHandlerLogger;

  private subscription: Subscription | undefined;

  constructor(deps: VoteSubmittedEventHandlerDeps) {
    this.eventBus = deps.eventBus;
    this.markVoteCast = deps.markVoteCast;
    this.processed = deps.processed ?? new InMemoryProcessedEventRegistry();
    this.logger = deps.logger;
  }

  /**
   * Subscribes to `crypto.vote.submitted`. Idempotent — a second call without
   * {@link stop} is ignored.
   */
  start(): void {
    if (this.subscription !== undefined) {
      return;
    }
    this.subscription = this.eventBus.subscribe<VoteSubmittedPayload>(
      VOTE_SUBMITTED_EVENT,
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
   * Returns `true` only when this delivery invoked MarkVoteCast successfully.
   */
  async handle(
    event: DomainEventEnvelope<VoteSubmittedPayload>,
  ): Promise<boolean> {
    const voteToken = this.readField(event, "voteToken");
    if (!voteToken) {
      // No idempotency key → cannot dedupe or correlate; safe no-op.
      this.logger?.warn("vote-submitted: event without voteToken; skipping", {
        eventId: event.eventId,
      });
      return false;
    }

    try {
      if (await this.processed.has(voteToken)) {
        // Already handled this token (at-least-once redelivery) — no-op.
        return false;
      }

      const voterId = this.readField(event, "voterId");
      const electionId = this.readField(event, "electionId");
      if (!voterId || !electionId) {
        // No matching identity data yet (vote-crypto not emitting it) — safe
        // no-op. Do NOT mark processed, so a later full delivery can act.
        this.logger?.info(
          "vote-submitted: no matching voter/election data; skipping (no-op)",
          { eventId: event.eventId },
        );
        return false;
      }

      const result = await this.markVoteCast.execute({
        voterId,
        electionId,
        voteToken,
        channel: VoteChannel.ONLINE,
      });

      if (result.isErr()) {
        this.logger?.error("vote-submitted: MarkVoteCast failed", {
          eventId: event.eventId,
          error: result.error.message,
        });
        return false;
      }

      // Mark processed only after success → transient failures are retried.
      await this.processed.add(voteToken);
      this.logger?.info("vote-submitted: vote cast recorded", {
        eventId: event.eventId,
        state: result.value.state,
        idempotent: result.value.idempotent,
      });
      return true;
    } catch (cause) {
      this.logger?.error("vote-submitted: handler error", {
        eventId: event.eventId,
        error: cause instanceof Error ? cause.message : String(cause),
      });
      return false;
    }
  }

  /** Reads a field from the payload, falling back to envelope metadata. */
  private readField(
    event: DomainEventEnvelope<VoteSubmittedPayload>,
    field: keyof VoteSubmittedPayload,
  ): string | undefined {
    const fromPayload = (event.payload as Record<string, unknown> | undefined)?.[
      field
    ];
    if (typeof fromPayload === "string" && fromPayload.length > 0) {
      return fromPayload;
    }
    const fromMeta = event.metadata?.[field];
    return typeof fromMeta === "string" && fromMeta.length > 0
      ? fromMeta
      : undefined;
  }
}
