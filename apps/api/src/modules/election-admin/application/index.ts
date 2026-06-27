/**
 * election-admin/application — use cases, unit-local ports, the provided sync
 * query port, and event-envelope glue (Clean Architecture application layer).
 *
 * Pure TypeScript: depends only on the election-admin `domain`, the foundation
 * `core/domain` primitives, and the shared-kernel port interfaces
 * (`@election/shared-types`). No framework / IO imports (ESLint-enforced).
 *
 * Public surface:
 *   - Consumed ports: ElectionRepositoryPort, PollSchedulerPort, MetricsAggregatorPort
 *   - Provided port + impl: ElectionConfigQueryPort / ElectionConfigQuery
 *   - Use cases: CreateElectionEvent, ConfigurePollSchedule, OpenPoll, ClosePoll,
 *                TriggerEmergencyControl, GetMonitorSnapshot
 *   - Event-envelope mapping helper (toEventEnvelope)
 */

// Ports (consumed + provided contracts).
export type {
  ElectionRepositoryPort,
  PollSchedulerPort,
  MetricsAggregatorPort,
  MonitorSnapshot,
  TurnoutMetrics,
  DistrictTurnout,
  SystemHealthMetrics,
  SystemHealthStatus,
  SecurityEventMetrics,
  ElectionConfigQueryPort,
  CandidateView,
  PollStatusView,
} from "./ports";

// Provided sync-port implementation.
export { ElectionConfigQuery } from "./services";

// Use cases.
export {
  CreateElectionEvent,
  ConfigurePollSchedule,
  OpenPoll,
  ClosePoll,
  TriggerEmergencyControl,
  GetMonitorSnapshot,
} from "./use-cases";
export type {
  CreateElectionEventRequest,
  CreateElectionEventResult,
  CreateElectionEventDeps,
  ConfigurePollScheduleRequest,
  ConfigurePollScheduleResult,
  ConfigurePollScheduleDeps,
  OpenPollRequest,
  OpenPollResult,
  OpenPollDeps,
  ClosePollRequest,
  ClosePollResult,
  ClosePollDeps,
  EmergencyAction,
  TriggerEmergencyControlRequest,
  TriggerEmergencyControlResult,
  TriggerEmergencyControlDeps,
  GetMonitorSnapshotRequest,
  GetMonitorSnapshotDeps,
} from "./use-cases";

// Event-envelope mapping (application glue for the EventBus / outbox).
export {
  toEventEnvelope,
  ELECTION_AGGREGATE_TYPE,
  POLL_SCHEDULE_AGGREGATE_TYPE,
} from "./support/event-envelope";
