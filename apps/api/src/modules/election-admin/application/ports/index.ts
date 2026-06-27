/**
 * Barrel for election-admin application ports. Pure TypeScript — no framework /
 * IO imports.
 *
 * Consumed ports (implemented by infrastructure in Phases 3–4):
 *   - ElectionRepositoryPort
 *   - PollSchedulerPort
 *   - MetricsAggregatorPort
 *
 * Provided port (implemented inside this application layer, exported for other
 * units to consume):
 *   - ElectionConfigQueryPort
 */
export type { ElectionRepositoryPort } from "./election-repository-port";
export type { PollSchedulerPort } from "./poll-scheduler-port";
export type {
  MetricsAggregatorPort,
  MonitorSnapshot,
  TurnoutMetrics,
  DistrictTurnout,
  SystemHealthMetrics,
  SystemHealthStatus,
  SecurityEventMetrics,
} from "./metrics-aggregator-port";
export type {
  ElectionConfigQueryPort,
  CandidateView,
  PollStatusView,
} from "./election-config-query-port";
