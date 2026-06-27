/**
 * election-admin scheduler infrastructure
 * (`modules/election-admin/infrastructure/scheduler`).
 *
 * Timer-based, idempotent + Redis-leader-locked implementation of the
 * `PollSchedulerPort` (design Risk #1). Wire at the composition root (task 5.3)
 * via the {@link POLL_SCHEDULER} / {@link POLL_TRIGGER_HANDLERS} tokens.
 */
export {
  NestSchedulerAdapter,
  type NestSchedulerAdapterDeps,
  type NestSchedulerAdapterOptions,
  type PollTriggerHandlers,
  type PollAction,
  type SchedulerLogger,
} from "./nest-scheduler.adapter";
export { POLL_SCHEDULER, POLL_TRIGGER_HANDLERS } from "./scheduler.tokens";
