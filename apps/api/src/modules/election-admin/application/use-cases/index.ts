/**
 * Barrel for election-admin application use cases. Pure TypeScript — no
 * framework / IO imports. Use cases orchestrate the flow via ports + domain.
 */
export { CreateElectionEvent } from "./create-election-event";
export type {
  CreateElectionEventRequest,
  CreateElectionEventResult,
  CreateElectionEventDeps,
} from "./create-election-event";

export { ConfigurePollSchedule } from "./configure-poll-schedule";
export type {
  ConfigurePollScheduleRequest,
  ConfigurePollScheduleResult,
  ConfigurePollScheduleDeps,
} from "./configure-poll-schedule";

export { OpenPoll } from "./open-poll";
export type { OpenPollRequest, OpenPollResult, OpenPollDeps } from "./open-poll";

export { ClosePoll } from "./close-poll";
export type { ClosePollRequest, ClosePollResult, ClosePollDeps } from "./close-poll";

export { TriggerEmergencyControl } from "./trigger-emergency-control";
export type {
  EmergencyAction,
  TriggerEmergencyControlRequest,
  TriggerEmergencyControlResult,
  TriggerEmergencyControlDeps,
} from "./trigger-emergency-control";

export { GetMonitorSnapshot } from "./get-monitor-snapshot";
export type {
  GetMonitorSnapshotRequest,
  GetMonitorSnapshotDeps,
} from "./get-monitor-snapshot";
