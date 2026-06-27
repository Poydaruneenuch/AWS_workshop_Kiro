/**
 * PollSchedulerPort — unit-local application port that programs time-based
 * triggers to open/close a poll at the configured instants.
 *
 * Implemented only by the infrastructure layer (Phase 4 —
 * `NestSchedulerAdapter` over `@nestjs/schedule`, idempotent + Redis
 * leader-lock; design Risk #1). The scheduler is only a *trigger*: the
 * authoritative open/close decision is the on-request time check via
 * {@link PollWindowPolicy}. The application layer programs against this
 * interface only. Pure TypeScript — no framework / IO imports.
 *
 * Adapters may throw `DependencyUnavailableError` (foundation) when the backing
 * scheduler is unavailable.
 */

/** Programs and cancels the open/close triggers for an election's poll. */
export interface PollSchedulerPort {
  /** Schedules the poll-open trigger for `electionId` at `openAt`. */
  scheduleOpen(electionId: string, openAt: Date): Promise<void>;

  /** Schedules (or reschedules) the poll-close trigger for `electionId` at `closeAt`. */
  scheduleClose(electionId: string, closeAt: Date): Promise<void>;

  /** Cancels any pending open/close triggers for `electionId`. */
  cancel(electionId: string): Promise<void>;
}
