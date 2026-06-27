/**
 * ReconciliationPolicy — pure domain service that reconciles pending vote casts
 * against a snapshot of central-polling (booth) records (US-004).
 *
 * Rule (correctness.md — P-VR2): for each cast,
 *   - terminal casts (CONFIRMED / RECONCILED / DUPLICATE_DETECTED) are left
 *     untouched — reconciliation never regresses a resolved cast; and
 *   - a PENDING_RECONCILIATION cast resolves deterministically from the booth
 *     snapshot:
 *       · a matching `(voterId, electionId)` booth record  → DUPLICATE_DETECTED
 *       · no matching booth record                          → RECONCILED
 *
 * The decision is a total function of `(records, booth)` and therefore
 * idempotent: re-running it on its own output yields the same result (a stable
 * fixpoint), since every PENDING cast has already become terminal.
 *
 * Operates on plain structural views so it works equally on a {@link VoteCastStatus}
 * aggregate (via its getters) or a plain snapshot, and so outputs are directly
 * comparable. Pure TypeScript — no framework / IO imports.
 */

import { VoteCastState } from "./vote-cast-state";

/** Minimal view of a cast the policy reconciles. */
export interface ReconcilableCast {
  /** Voter the cast belongs to. */
  readonly voterId: string;
  /** Election the cast belongs to. */
  readonly electionId: string;
  /** Current state of the cast. */
  readonly state: VoteCastState;
}

/** A central-polling (booth) record indicating a voter cast at a booth. */
export interface BoothRecord {
  /** Voter who cast at a booth. */
  readonly voterId: string;
  /** Election the booth cast belongs to. */
  readonly electionId: string;
}

/** The resolved state of a cast after reconciliation. */
export interface ReconciliationOutcome {
  /** Voter the cast belongs to. */
  readonly voterId: string;
  /** Election the cast belongs to. */
  readonly electionId: string;
  /** Resolved state (terminal for any input that was PENDING). */
  readonly state: VoteCastState;
}

/** `(voterId, electionId)` composite key. */
function key(voterId: string, electionId: string): string {
  return `${voterId}::${electionId}`;
}

/** Pure reconciliation decision logic (no mutable state, no IO). */
export class ReconciliationPolicy {
  /**
   * Resolves the state a single PENDING cast should take given the booth
   * snapshot. Non-pending casts are returned unchanged (no regression).
   */
  static resolveState(cast: ReconcilableCast, boothKeys: ReadonlySet<string>): VoteCastState {
    if (cast.state !== VoteCastState.PENDING_RECONCILIATION) {
      return cast.state;
    }
    return boothKeys.has(key(cast.voterId, cast.electionId))
      ? VoteCastState.DUPLICATE_DETECTED
      : VoteCastState.RECONCILED;
  }

  /**
   * Reconciles a list of casts against a booth snapshot, returning one outcome
   * per input cast (order preserved). Deterministic and idempotent.
   */
  static reconcile(
    casts: readonly ReconcilableCast[],
    booth: readonly BoothRecord[],
  ): ReconciliationOutcome[] {
    const boothKeys = new Set<string>(booth.map((b) => key(b.voterId, b.electionId)));
    return casts.map((cast) => ({
      voterId: cast.voterId,
      electionId: cast.electionId,
      state: ReconciliationPolicy.resolveState(cast, boothKeys),
    }));
  }
}
