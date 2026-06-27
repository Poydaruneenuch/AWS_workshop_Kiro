/**
 * TallyResultRepository (CONSUMED) — persistence for the {@link TallySession}
 * aggregate and its result entities ({@link TallyResult},
 * {@link DistrictResult}). Implemented by the infrastructure layer (Wave 4,
 * Prisma + UnitOfWork); the application layer treats it as a black box.
 *
 * The store is append-only AFTER publish (data-model.md — a DB trigger rejects
 * UPDATE/DELETE on published results); the application never reaches for a
 * transaction itself — `saveDecryptedResults` persists the session-state
 * transition together with the results in ONE unit of work.
 *
 * Pure TypeScript — no framework / IO imports.
 */
import type { DistrictResult, TallyResult, TallySession } from "../../domain";
import type { PublishedResultsView } from "./results-view";

/** The decrypted-tally write: the session transition + its result entities. */
export interface SaveDecryptedResultsInput {
  /** The session now in `DECRYPTED` state (its new state is persisted). */
  readonly session: TallySession;
  /** The citywide governor result + turnout / no-vote + transcript. */
  readonly tallyResult: TallyResult;
  /** The per-district council results (one per district tallied). */
  readonly districtResults: readonly DistrictResult[];
}

/** Persistence for the tally session + its results (consumed by counting-results). */
export interface TallyResultRepository {
  /**
   * Loads the {@link TallySession} for an election (rehydrated), or `null` when
   * no session exists yet.
   */
  loadSession(electionId: string): Promise<TallySession | null>;

  /**
   * Upserts a {@link TallySession} by its `electionId` (the lifecycle row). Used
   * for the READY / COLLECTING_SHARES / PUBLISHED transitions that carry no
   * result entities.
   */
  saveSession(session: TallySession): Promise<void>;

  /**
   * Persists a decrypted tally: the session's `DECRYPTED` transition together
   * with the {@link TallyResult} + {@link DistrictResult}s, atomically (one unit
   * of work). The result rows become append-only once the session publishes.
   */
  saveDecryptedResults(input: SaveDecryptedResultsInput): Promise<void>;

  /**
   * Reads the published, identity-free results projection for an election, or
   * `null` when the tally has not been published yet (fail-closed public read).
   */
  findPublishedResults(electionId: string): Promise<PublishedResultsView | null>;
}
