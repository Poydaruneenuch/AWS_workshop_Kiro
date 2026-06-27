/**
 * RedisMetricsAggregator — infrastructure adapter implementing
 * {@link MetricsAggregatorPort} (election-admin, task 4.2).
 *
 * ## Responsibility
 * Maintains the real-time monitor counters for an election in Redis (ephemeral,
 * per design D3-4 — never queries Postgres during peak) by subscribing to
 * domain events on the foundation {@link EventBus}, and serves the aggregated
 * {@link MonitorSnapshot} on demand for `GET /monitor/snapshot` and the SSE push.
 *
 * ## Event subscriptions
 *   - `crypto.vote.submitted` → `INCR monitor:turnout:{electionId}` and, when the
 *     event carries a `districtCode`, `INCR monitor:turnout:{electionId}:{districtCode}`
 *     (plus `SADD monitor:turnout:{electionId}:districts {districtCode}` so the
 *     snapshot can enumerate the districts that have votes).
 *   - security events (configurable patterns, default `security.**`) → pushed onto
 *     `monitor:security:{electionId}` (capped list of recent events) with running
 *     `:count` / `:critical` counters.
 *
 * The vote-submitted payload is read defensively: `electionId` / `districtCode`
 * are taken from the event payload, falling back to the envelope metadata, and
 * events without an `electionId` are skipped (cannot be bucketed). Consumers must
 * be idempotent at-least-once; handler errors are logged and swallowed so one bad
 * event never blocks aggregation.
 *
 * Redis keys (data-model.md → "Redis (ephemeral monitor metrics)"):
 *   - `monitor:turnout:{electionId}`                  — citywide vote counter
 *   - `monitor:turnout:{electionId}:{districtCode}`   — per-district vote counter
 *   - `monitor:turnout:{electionId}:districts`        — set of districts seen
 *   - `monitor:security:{electionId}`                 — capped list of recent events
 *   - `monitor:security:{electionId}:count|:critical` — running security counters
 *   - `monitor:eligible:{electionId}[:{districtCode}]`— eligible-voter denominators
 *   - `monitor:health:{electionId}`                   — system-health vitals (JSON)
 *
 * Framework/IO is allowed here (infrastructure layer); the domain/application
 * layers stay pure and depend only on {@link MetricsAggregatorPort}.
 */
import type { Redis } from "ioredis";

import type {
  DomainEventEnvelope,
  EventBus,
  Subscription,
} from "@election/shared-types";

import { DependencyUnavailableError } from "../../../../core/domain";
import type {
  DistrictTurnout,
  MetricsAggregatorPort,
  MonitorSnapshot,
  SecurityEventMetrics,
  SystemHealthMetrics,
  SystemHealthStatus,
  TurnoutMetrics,
} from "../../application/ports";

/** Canonical event name for an encrypted-vote submission (integration.md). */
export const VOTE_SUBMITTED_EVENT = "crypto.vote.submitted";

/** Default event-name patterns treated as security events. */
export const DEFAULT_SECURITY_EVENT_PATTERNS: ReadonlyArray<string> = [
  "security.**",
];

/** Defensive view of a vote-submitted payload (unlinkable — no identity). */
interface VoteSubmittedPayload {
  readonly electionId?: string;
  readonly districtCode?: string;
}

/** Defensive view of a security-event payload. */
interface SecurityEventPayload {
  readonly electionId?: string;
  readonly severity?: string;
  readonly critical?: boolean;
}

/** Minimal structured-logging surface (foundation Pino logger satisfies it). */
export interface MetricsLogger {
  warn(message: string, context?: Record<string, unknown>): void;
  error(message: string, context?: Record<string, unknown>): void;
}

/** Optional time source (defaults to system clock) for `capturedAt`. */
export interface MetricsClock {
  now(): Date;
}

/** Tuning options for {@link RedisMetricsAggregator}. */
export interface RedisMetricsAggregatorOptions {
  /** Event-name patterns subscribed as security events. */
  readonly securityEventPatterns?: ReadonlyArray<string>;
  /** Max retained recent security events per election (default 100). */
  readonly securityListLimit?: number;
}

/** Construction dependencies for {@link RedisMetricsAggregator}. */
export interface RedisMetricsAggregatorDeps {
  /** Foundation Redis (ioredis) client. */
  readonly redis: Redis;
  /** Foundation in-process EventBus. */
  readonly eventBus: EventBus;
  /** Optional structured logger. */
  readonly logger?: MetricsLogger;
  /** Optional clock for deterministic `capturedAt`. */
  readonly clock?: MetricsClock;
  /** Optional tuning. */
  readonly options?: RedisMetricsAggregatorOptions;
}

/** A recent security-event summary persisted in the Redis list. */
interface SecurityEventEntry {
  readonly eventId: string;
  readonly eventName: string;
  readonly occurredAt: string;
  readonly critical: boolean;
}

const HEALTHY_DEFAULT: SystemHealthMetrics = {
  status: "HEALTHY",
  activeSessions: 0,
  avgResponseTimeMs: 0,
  errorRate: 0,
};

export class RedisMetricsAggregator implements MetricsAggregatorPort {
  private readonly redis: Redis;
  private readonly eventBus: EventBus;
  private readonly logger?: MetricsLogger;
  private readonly clock?: MetricsClock;
  private readonly securityPatterns: ReadonlyArray<string>;
  private readonly securityListLimit: number;

  private readonly subscriptions: Subscription[] = [];

  constructor(deps: RedisMetricsAggregatorDeps) {
    this.redis = deps.redis;
    this.eventBus = deps.eventBus;
    this.logger = deps.logger;
    this.clock = deps.clock;
    this.securityPatterns =
      deps.options?.securityEventPatterns ?? DEFAULT_SECURITY_EVENT_PATTERNS;
    this.securityListLimit = deps.options?.securityListLimit ?? 100;
  }

  // -- Lifecycle ------------------------------------------------------------

  /**
   * Subscribes to the domain events this aggregator consumes. Idempotent — a
   * second call without {@link stop} is ignored.
   */
  start(): void {
    if (this.subscriptions.length > 0) {
      return;
    }
    this.subscriptions.push(
      this.eventBus.subscribe<VoteSubmittedPayload>(
        VOTE_SUBMITTED_EVENT,
        (event) => this.onVoteSubmitted(event),
      ),
    );
    for (const pattern of this.securityPatterns) {
      this.subscriptions.push(
        this.eventBus.subscribe<SecurityEventPayload>(pattern, (event) =>
          this.onSecurityEvent(event),
        ),
      );
    }
  }

  /** Removes all subscriptions. Safe to call multiple times. */
  stop(): void {
    while (this.subscriptions.length > 0) {
      this.subscriptions.pop()?.unsubscribe();
    }
  }

  /** Nest lifecycle hook — begin consuming events when the module boots. */
  onModuleInit(): void {
    this.start();
  }

  /** Nest lifecycle hook — stop consuming events on shutdown. */
  onModuleDestroy(): void {
    this.stop();
  }

  // -- Event handlers -------------------------------------------------------

  /** Aggregates a `crypto.vote.submitted` event into turnout counters. */
  private async onVoteSubmitted(
    event: DomainEventEnvelope<VoteSubmittedPayload>,
  ): Promise<void> {
    const electionId = this.readField(event, "electionId");
    if (!electionId) {
      this.logger?.warn("metrics: vote-submitted event without electionId", {
        eventId: event.eventId,
      });
      return;
    }
    const districtCode = this.readField(event, "districtCode");

    try {
      await this.redis.incr(this.turnoutKey(electionId));
      if (districtCode) {
        await this.redis.incr(this.turnoutKey(electionId, districtCode));
        await this.redis.sadd(this.districtsKey(electionId), districtCode);
      }
    } catch (cause) {
      this.logger?.error("metrics: failed to record turnout", {
        eventId: event.eventId,
        error: cause instanceof Error ? cause.message : String(cause),
      });
    }
  }

  /** Records a security event onto the capped list + running counters. */
  private async onSecurityEvent(
    event: DomainEventEnvelope<SecurityEventPayload>,
  ): Promise<void> {
    const electionId = this.readField(event, "electionId");
    if (!electionId) {
      this.logger?.warn("metrics: security event without electionId", {
        eventId: event.eventId,
        eventName: event.eventName,
      });
      return;
    }

    const critical = this.isCritical(event.payload);
    const entry: SecurityEventEntry = {
      eventId: event.eventId,
      eventName: event.eventName,
      occurredAt: event.occurredAt,
      critical,
    };

    try {
      const listKey = this.securityKey(electionId);
      await this.redis.lpush(listKey, JSON.stringify(entry));
      await this.redis.ltrim(listKey, 0, this.securityListLimit - 1);
      await this.redis.incr(`${listKey}:count`);
      if (critical) {
        await this.redis.incr(`${listKey}:critical`);
      }
    } catch (cause) {
      this.logger?.error("metrics: failed to record security event", {
        eventId: event.eventId,
        error: cause instanceof Error ? cause.message : String(cause),
      });
    }
  }

  // -- Read side ------------------------------------------------------------

  /** {@inheritDoc MetricsAggregatorPort.getSnapshot} */
  async getSnapshot(electionId: string): Promise<MonitorSnapshot> {
    try {
      const [turnout, byDistrict, systemHealth, securityEvents] =
        await Promise.all([
          this.readTurnout(electionId),
          this.readDistrictTurnout(electionId),
          this.readSystemHealth(electionId),
          this.readSecurityEvents(electionId),
        ]);

      return {
        electionId,
        turnout,
        byDistrict,
        systemHealth,
        securityEvents,
        capturedAt: this.now().toISOString(),
      };
    } catch (cause) {
      if (cause instanceof DependencyUnavailableError) {
        throw cause;
      }
      throw new DependencyUnavailableError(
        `Failed to read monitor snapshot for election "${electionId}"`,
        { cause },
      );
    }
  }

  // -- Seeding helpers (denominators / health are set out-of-band) ----------

  /** Sets the citywide eligible-voter denominator for turnout percentages. */
  async setEligibleVoters(electionId: string, count: number): Promise<void> {
    await this.redis.set(this.eligibleKey(electionId), String(count));
  }

  /** Sets a district's eligible-voter denominator. */
  async setDistrictEligibleVoters(
    electionId: string,
    districtCode: string,
    count: number,
  ): Promise<void> {
    await this.redis.set(
      this.eligibleKey(electionId, districtCode),
      String(count),
    );
  }

  /** Publishes the current system-health vitals for the monitor. */
  async setSystemHealth(
    electionId: string,
    health: SystemHealthMetrics,
  ): Promise<void> {
    await this.redis.set(this.healthKey(electionId), JSON.stringify(health));
  }

  // -- Internals ------------------------------------------------------------

  private async readTurnout(electionId: string): Promise<TurnoutMetrics> {
    const [totalVotes, eligibleVoters] = await Promise.all([
      this.readCount(this.turnoutKey(electionId)),
      this.readCount(this.eligibleKey(electionId)),
    ]);
    return {
      eligibleVoters,
      totalVotes,
      turnoutPercentage: percentage(totalVotes, eligibleVoters),
    };
  }

  private async readDistrictTurnout(
    electionId: string,
  ): Promise<DistrictTurnout[]> {
    const districts = await this.redis.smembers(this.districtsKey(electionId));
    districts.sort();

    const rows = await Promise.all(
      districts.map(async (districtCode): Promise<DistrictTurnout> => {
        const [totalVotes, eligible] = await Promise.all([
          this.readCount(this.turnoutKey(electionId, districtCode)),
          this.readCount(this.eligibleKey(electionId, districtCode)),
        ]);
        return {
          districtCode,
          totalVotes,
          turnoutPercentage: percentage(totalVotes, eligible),
        };
      }),
    );
    return rows;
  }

  private async readSystemHealth(
    electionId: string,
  ): Promise<SystemHealthMetrics> {
    const raw = await this.redis.get(this.healthKey(electionId));
    if (raw === null) {
      return HEALTHY_DEFAULT;
    }
    try {
      const parsed = JSON.parse(raw) as Partial<SystemHealthMetrics>;
      return {
        status: normalizeStatus(parsed.status),
        activeSessions: toNonNegative(parsed.activeSessions),
        avgResponseTimeMs: toNonNegative(parsed.avgResponseTimeMs),
        errorRate: clamp01(parsed.errorRate),
      };
    } catch {
      return HEALTHY_DEFAULT;
    }
  }

  private async readSecurityEvents(
    electionId: string,
  ): Promise<SecurityEventMetrics> {
    const listKey = this.securityKey(electionId);
    const [countRaw, criticalRaw, head] = await Promise.all([
      this.redis.get(`${listKey}:count`),
      this.redis.get(`${listKey}:critical`),
      this.redis.lrange(listKey, 0, 0),
    ]);

    const fallbackLen =
      countRaw === null ? await this.redis.llen(listKey) : 0;
    const total = countRaw === null ? fallbackLen : toInt(countRaw);
    const critical = criticalRaw === null ? 0 : toInt(criticalRaw);

    let lastEventAt: string | null = null;
    if (head.length > 0) {
      try {
        lastEventAt = (JSON.parse(head[0]) as SecurityEventEntry).occurredAt;
      } catch {
        lastEventAt = null;
      }
    }

    return { total, critical, lastEventAt };
  }

  private async readCount(key: string): Promise<number> {
    const raw = await this.redis.get(key);
    return raw === null ? 0 : toInt(raw);
  }

  private readField(
    event: DomainEventEnvelope<VoteSubmittedPayload | SecurityEventPayload>,
    field: "electionId" | "districtCode",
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

  private isCritical(payload: SecurityEventPayload | undefined): boolean {
    if (!payload) {
      return false;
    }
    if (payload.critical === true) {
      return true;
    }
    return (payload.severity ?? "").toUpperCase() === "CRITICAL";
  }

  private now(): Date {
    return this.clock ? this.clock.now() : new Date();
  }

  private turnoutKey(electionId: string, districtCode?: string): string {
    return districtCode
      ? `monitor:turnout:${electionId}:${districtCode}`
      : `monitor:turnout:${electionId}`;
  }

  private districtsKey(electionId: string): string {
    return `monitor:turnout:${electionId}:districts`;
  }

  private securityKey(electionId: string): string {
    return `monitor:security:${electionId}`;
  }

  private eligibleKey(electionId: string, districtCode?: string): string {
    return districtCode
      ? `monitor:eligible:${electionId}:${districtCode}`
      : `monitor:eligible:${electionId}`;
  }

  private healthKey(electionId: string): string {
    return `monitor:health:${electionId}`;
  }
}

/** Computes a percentage in `[0, 100]`, rounded to 2 dp; 0 when denom ≤ 0. */
function percentage(numerator: number, denominator: number): number {
  if (denominator <= 0) {
    return 0;
  }
  return Math.round((numerator / denominator) * 10_000) / 100;
}

/** Parses a Redis integer string, defaulting to 0. */
function toInt(raw: string): number {
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) ? value : 0;
}

function toNonNegative(value: number | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

function clamp01(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return 0;
  }
  return Math.min(1, Math.max(0, value));
}

function normalizeStatus(status: SystemHealthStatus | undefined): SystemHealthStatus {
  return status === "DEGRADED" || status === "UNHEALTHY" ? status : "HEALTHY";
}
