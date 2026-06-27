/**
 * Dependency-injection tokens for the election-admin scheduler infrastructure
 * (`modules/election-admin/infrastructure/scheduler`).
 *
 * The composition root (module wiring, task 5.3) binds these symbols so the
 * application layer depends only on the abstract {@link PollSchedulerPort}
 * (and the trigger handlers) without importing the concrete
 * {@link NestSchedulerAdapter} — preserving the Clean Architecture dependency
 * rule.
 */

/** Token bound to a `PollSchedulerPort` implementation (NestSchedulerAdapter). */
export const POLL_SCHEDULER = Symbol.for("election.admin.pollScheduler");

/**
 * Token bound to the `PollTriggerHandlers` the scheduler invokes when a
 * timer fires (wired to the OpenPoll / ClosePoll use cases at the root).
 */
export const POLL_TRIGGER_HANDLERS = Symbol.for(
  "election.admin.pollTriggerHandlers",
);
