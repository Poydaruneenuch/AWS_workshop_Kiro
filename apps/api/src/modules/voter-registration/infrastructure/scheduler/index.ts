/**
 * voter-registration scheduler infrastructure
 * (`modules/voter-registration/infrastructure/scheduler`).
 *
 * Recurring, Redis-leader-locked trigger for the ReconcilePendingVotes use case
 * (US-004, D3-5; design Risk #2). Wire at the composition root via the
 * {@link RECONCILIATION_SCHEDULER} / {@link RECONCILE_TRIGGER} tokens.
 */
export {
  ReconciliationScheduler,
  DEFAULT_RECONCILE_INTERVAL_MS,
  DEFAULT_RECONCILE_LOCK_TTL_MS,
  DEFAULT_RECONCILE_LOCK_KEY,
  type ReconciliationSchedulerDeps,
  type ReconciliationSchedulerOptions,
  type ReconcileTrigger,
  type SchedulerLogger,
} from "./reconciliation-scheduler";
export { RECONCILIATION_SCHEDULER, RECONCILE_TRIGGER } from "./scheduler.tokens";
