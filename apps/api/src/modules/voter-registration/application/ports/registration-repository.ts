/**
 * RegistrationRepository — unit-local application port for persisting and
 * loading the {@link OnlineRegistration} aggregate (US-002).
 *
 * Implemented by `PrismaRegistrationRepository` in infrastructure (Phase 3),
 * which enforces the `unique(voterId, electionId)` constraint (data-model.md,
 * D3-6). The application layer programs against this interface only.
 *
 * Pure TypeScript — no framework / IO imports.
 */

import type { OnlineRegistration } from "../../domain";

/** Persistence contract for online registrations. */
export interface RegistrationRepository {
  /** Inserts a new {@link OnlineRegistration}. */
  save(registration: OnlineRegistration): Promise<void>;

  /**
   * Loads the registration for `(voterId, electionId)`, or `null` when the
   * voter has not registered online for that election.
   */
  findByVoterAndElection(voterId: string, electionId: string): Promise<OnlineRegistration | null>;
}
