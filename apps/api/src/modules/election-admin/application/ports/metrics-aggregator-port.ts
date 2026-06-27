/**
 * MetricsAggregatorPort — unit-local read port exposing the real-time monitor
 * snapshot for an election.
 *
 * Implemented only by the infrastructure layer (Phase 4 —
 * `RedisMetricsAggregator`, which subscribes to domain events
 * (vote-submitted, security, health) and aggregates counters in Redis). The
 * application layer (e.g. {@link GetMonitorSnapshot}) programs against this
 * interface only. Pure TypeScript — no framework / IO imports.
 *
 * Adapters may throw `DependencyUnavailableError` (foundation) when the backing
 * store is unavailable.
 */

/** Overall, citywide turnout figures. */
export interface TurnoutMetrics {
  /** Eligible voters registered for the online channel. */
  readonly eligibleVoters: number;
  /** Total votes cast so far. */
  readonly totalVotes: number;
  /** Turnout as a percentage in `[0, 100]`. */
  readonly turnoutPercentage: number;
}

/** Per-district turnout breakdown. */
export interface DistrictTurnout {
  /** District code (กทม. district). */
  readonly districtCode: string;
  /** Votes cast within the district. */
  readonly totalVotes: number;
  /** District turnout as a percentage in `[0, 100]`. */
  readonly turnoutPercentage: number;
}

/** Coarse system-health classification surfaced to the EC monitor. */
export type SystemHealthStatus = "HEALTHY" | "DEGRADED" | "UNHEALTHY";

/** System-health vitals during the poll. */
export interface SystemHealthMetrics {
  /** Coarse health classification. */
  readonly status: SystemHealthStatus;
  /** Active authenticated sessions. */
  readonly activeSessions: number;
  /** Rolling average request latency, in milliseconds. */
  readonly avgResponseTimeMs: number;
  /** Rolling error rate as a fraction in `[0, 1]`. */
  readonly errorRate: number;
}

/** Security-event counters for the monitor. */
export interface SecurityEventMetrics {
  /** Total security events observed. */
  readonly total: number;
  /** Of which are classified critical. */
  readonly critical: number;
  /** When the most recent event occurred (ISO-8601), or `null`. */
  readonly lastEventAt: string | null;
}

/** The full monitor snapshot for one election. */
export interface MonitorSnapshot {
  /** The election this snapshot describes. */
  readonly electionId: string;
  /** Citywide turnout. */
  readonly turnout: TurnoutMetrics;
  /** Per-district turnout breakdown. */
  readonly byDistrict: readonly DistrictTurnout[];
  /** System-health vitals. */
  readonly systemHealth: SystemHealthMetrics;
  /** Security-event counters. */
  readonly securityEvents: SecurityEventMetrics;
  /** When the snapshot was captured (ISO-8601). */
  readonly capturedAt: string;
}

/** Read-side aggregator for the real-time election monitor. */
export interface MetricsAggregatorPort {
  /** Returns the current {@link MonitorSnapshot} for `electionId`. */
  getSnapshot(electionId: string): Promise<MonitorSnapshot>;
}
