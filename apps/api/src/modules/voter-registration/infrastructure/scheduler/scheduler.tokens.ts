/**
 * Dependency-injection tokens for the voter-registration scheduler
 * infrastructure (`modules/voter-registration/infrastructure/scheduler`).
 *
 * The composition root binds these symbols so the application layer depends
 * only on the abstract {@link ReconcileTrigger} (wired to the
 * ReconcilePendingVotes use case) without importing the concrete
 * {@link ReconciliationScheduler} — preserving the Clean Architecture
 * dependency rule.
 */

/** Token bound to the {@link ReconciliationScheduler} instance. */
export const RECONCILIATION_SCHEDULER = Symbol.for(
  "election.voterRegistration.reconciliationScheduler",
);

/**
 * Token bound to the `ReconcileTrigger` the scheduler invokes each tick (wired
 * to the ReconcilePendingVotes use case at the composition root).
 */
export const RECONCILE_TRIGGER = Symbol.for(
  "election.voterRegistration.reconcileTrigger",
);
