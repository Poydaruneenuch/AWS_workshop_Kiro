/**
 * RegistrationWindowRepository — unit-local application port for loading an
 * election's online-{@link RegistrationWindow} (US-002, D3-8).
 *
 * The window is stored per election inside this unit (data-model.md —
 * `RegistrationWindow`, `unique(electionId)`) and implemented by
 * `PrismaRegistrationWindowRepository` in infrastructure (Phase 3). The
 * application layer programs against this interface only.
 *
 * Pure TypeScript — no framework / IO imports.
 */

import type { RegistrationWindow } from "../../domain";

/** Read contract for an election's registration window. */
export interface RegistrationWindowRepository {
  /**
   * Loads the {@link RegistrationWindow} for `electionId`, or `null` when no
   * window has been configured (treated as "registration closed").
   */
  findByElection(electionId: string): Promise<RegistrationWindow | null>;
}
