/**
 * ElectionRepositoryPort — unit-local application port for persisting and
 * loading the election-admin aggregates ({@link Election} and
 * {@link PollSchedule}).
 *
 * Implemented only by the infrastructure layer (Phase 3 —
 * `PrismaElectionRepository` via the foundation UnitOfWork). The application
 * layer programs against this interface only (Clean Architecture dependency
 * rule). Pure TypeScript — no framework / IO imports.
 *
 * Adapters may throw `DependencyUnavailableError` (foundation) when the backing
 * store is unavailable.
 */

import type { Election, PollSchedule } from "../../domain";

/** Persistence contract for the election-admin aggregates. */
export interface ElectionRepositoryPort {
  /** Inserts or updates an {@link Election} (and its candidates). */
  saveElection(election: Election): Promise<void>;

  /** Loads an {@link Election} by id, or `null` when absent. */
  loadElection(electionId: string): Promise<Election | null>;

  /**
   * Loads the single election currently in `ACTIVE` status, or `null` when
   * none is active. Used by the read-side {@link ElectionConfigQueryPort} to
   * resolve candidates for a district without an explicit election id.
   */
  findActiveElection(): Promise<Election | null>;

  /** Inserts or updates a {@link PollSchedule}. */
  savePollSchedule(schedule: PollSchedule): Promise<void>;

  /** Loads a {@link PollSchedule} by its own id, or `null` when absent. */
  loadPollSchedule(scheduleId: string): Promise<PollSchedule | null>;

  /**
   * Loads the {@link PollSchedule} owned by `electionId`, or `null` when the
   * election has no schedule yet.
   */
  loadPollScheduleByElection(electionId: string): Promise<PollSchedule | null>;
}
