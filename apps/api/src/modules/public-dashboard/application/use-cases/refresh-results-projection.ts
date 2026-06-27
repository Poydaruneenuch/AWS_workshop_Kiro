/**
 * RefreshResultsProjection — rebuilds the public dashboard projection from the
 * upstream published-results source (US-022.3). Triggered by the
 * `counting.results.published` consumer (at-least-once), so it MUST be
 * idempotent and never regress an already-published snapshot (P-PD3).
 *
 * Flow:
 *   1. pull the source via {@link ResultsQuerySourcePort};
 *   2. `null` → NO-OP (`ok` with outcome `"not-published"`) — never fabricate;
 *   3. project source → {@link PublicResultsView} via the pure
 *      `PublicResultsProjector` (`lastUpdatedAt = now`);
 *   4. monotonicity guard — if a stored projection already carries a STRICTLY
 *      newer `publishedAt`, skip (`ok` with outcome `"stale"`) so a late /
 *      out-of-order event cannot roll the snapshot back;
 *   5. otherwise persist (durable upsert) → warm cache → broadcast to SSE.
 *
 * Idempotency: the projection is a pure function of `(source, now)` and `save`
 * is an upsert, so applying the same source repeatedly leaves the stored
 * projection identical to applying it once (P-PD3). Pure TypeScript — no
 * framework / IO imports.
 */
import { AppError, Result, ok } from "../../../../core/domain";
import { PublicResultsProjector, type PublicResultsView } from "../../domain";
import type {
  ResultsProjectionCache,
  ResultsProjectionRepository,
  ResultsQuerySourcePort,
  ResultsStreamPublisher,
} from "../ports";

/** Outcome of a refresh attempt. */
export type RefreshOutcome =
  /** Source projected, persisted, cached, and broadcast. */
  | "refreshed"
  /** Source not published yet — no-op, nothing fabricated. */
  | "not-published"
  /** A strictly-newer snapshot already exists — no-op (no regression). */
  | "stale";

/** Request to refresh an election's public projection. */
export interface RefreshResultsProjectionRequest {
  /** Election whose projection to (re)build. */
  readonly electionId: string;
  /** Refresh time — stamped onto the projection as `lastUpdatedAt`. */
  readonly now: Date;
}

/** Result of a refresh attempt. */
export interface RefreshResultsProjectionResult {
  /** Election the refresh targeted. */
  readonly electionId: string;
  /** What the refresh did. */
  readonly outcome: RefreshOutcome;
  /** The current stored projection (`null` only when `"not-published"`). */
  readonly view: PublicResultsView | null;
}

/** Collaborators required by {@link RefreshResultsProjection}. */
export interface RefreshResultsProjectionDeps {
  /** Upstream published-results source (counting-results). */
  readonly source: ResultsQuerySourcePort;
  /** Durable projection store (upsert target). */
  readonly repository: ResultsProjectionRepository;
  /** Cache-aside tier (warmed with the fresh projection). */
  readonly cache: ResultsProjectionCache;
  /** SSE broadcast tier (pushed the fresh snapshot). */
  readonly publisher: ResultsStreamPublisher;
}

/** Parses an ISO-8601 `publishedAt` to epoch ms, or `null` when absent / invalid. */
function publishedAtMs(view: { readonly publishedAt?: string } | null): number | null {
  if (view === null || view.publishedAt === undefined) {
    return null;
  }
  const ms = Date.parse(view.publishedAt);
  return Number.isNaN(ms) ? null : ms;
}

/** Use case: rebuild the public dashboard projection from source (US-022.3). */
export class RefreshResultsProjection {
  constructor(private readonly deps: RefreshResultsProjectionDeps) {}

  async execute(
    request: RefreshResultsProjectionRequest,
  ): Promise<Result<RefreshResultsProjectionResult, AppError>> {
    const { electionId, now } = request;

    // 1. Pull the upstream source.
    const source = await this.deps.source.getPublishedResults(electionId);

    // 2. Not published yet — no-op, never fabricate.
    if (source === null) {
      return ok({ electionId, outcome: "not-published", view: null });
    }

    // 3. Project (pure) — identity-free whitelist + caller's refresh time.
    const view = PublicResultsProjector.project(source, {
      lastUpdatedAt: now.toISOString(),
    });

    // 4. Monotonicity guard — never regress to an older published snapshot.
    const existing = await this.deps.repository.findByElection(electionId);
    const existingMs = publishedAtMs(existing);
    const incomingMs = publishedAtMs(view);
    if (existing !== null && existingMs !== null && incomingMs !== null && incomingMs < existingMs) {
      return ok({ electionId, outcome: "stale", view: existing });
    }

    // 5. Persist (idempotent upsert) → warm cache → broadcast to SSE.
    await this.deps.repository.save(view);
    await this.deps.cache.set(electionId, view);
    await this.deps.publisher.publish(electionId, view);

    return ok({ electionId, outcome: "refreshed", view });
  }
}
