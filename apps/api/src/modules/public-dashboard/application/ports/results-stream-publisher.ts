/**
 * ResultsStreamPublisher (CONSUMED) — the broadcast tier that pushes a refreshed
 * public snapshot to live SSE subscribers (US-022.3). A Wave-3/4 infrastructure
 * adapter (`SseResultsStreamPublisher`) implements it as an in-process per-
 * election fan-out (e.g. an RxJS Subject) and also supplies the SSE stream the
 * controller exposes.
 *
 * Two responsibilities, both designed so an in-memory adapter can implement
 * them without IO:
 *   - `publish`   — broadcast the latest snapshot for an election to every
 *                   current subscriber (called by {@link RefreshResultsProjection}).
 *   - `subscribe` — register a listener for an election's snapshots and return a
 *                   {@link Subscription} handle the caller (the SSE controller via
 *                   {@link SubscribeResultsStream}) uses to unsubscribe.
 *
 * Broadcasts ONLY the identity-free {@link PublicResultsView}. Pure TypeScript —
 * no framework / IO imports.
 */
import type { Subscription } from "@election/shared-types";

import type { PublicResultsView } from "../../domain";

/** Listener invoked with each refreshed snapshot for a subscribed election. */
export type ResultsStreamListener = (view: PublicResultsView) => void;

/** Broadcast tier pushing refreshed public snapshots to SSE subscribers. */
export interface ResultsStreamPublisher {
  /**
   * Broadcasts `view` as the latest snapshot for `electionId` to every current
   * subscriber. May be sync (in-memory) or async — callers `await` it.
   */
  publish(electionId: string, view: PublicResultsView): Promise<void> | void;

  /**
   * Subscribes `listener` to `electionId`'s snapshot stream. Returns a
   * {@link Subscription} whose `unsubscribe()` removes the listener.
   */
  subscribe(electionId: string, listener: ResultsStreamListener): Subscription;
}
