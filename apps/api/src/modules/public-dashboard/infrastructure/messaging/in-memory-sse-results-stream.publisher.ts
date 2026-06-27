/**
 * InMemorySseResultsStreamPublisher — implements the application
 * {@link ResultsStreamPublisher} port as an in-process, per-instance fan-out
 * (US-022.3). It backs the SSE endpoint: {@link RefreshResultsProjection} calls
 * `publish` after each refresh, and the SSE controller (via
 * `SubscribeResultsStream`) calls `subscribe` to receive every subsequent
 * snapshot for an election.
 *
 * Per-instance / per-election: an internal `Map<electionId, Set<listener>>`
 * fans a published snapshot out to every current subscriber for that election.
 * `subscribe` returns a {@link Subscription} whose `unsubscribe()` removes the
 * listener (and prunes the empty set) so a disconnected SSE client leaks
 * nothing. Broadcasts ONLY the identity-free {@link PublicResultsView}.
 *
 * SCOPE (D3-5 / data-model.md): this is an in-process broadcast per API
 * instance — a horizontally-scaled deployment would front it with a shared
 * pub/sub (e.g. Redis); that is a Phase-2 concern. A listener that throws is
 * isolated so one bad subscriber never blocks the others.
 *
 * Outbound adapter — framework / IO is allowed here; the application layer
 * depends only on the {@link ResultsStreamPublisher} interface.
 */
import type { Subscription } from "@election/shared-types";

import type { ResultsStreamListener, ResultsStreamPublisher } from "../../application";
import type { PublicResultsView } from "../../domain";

export class InMemorySseResultsStreamPublisher implements ResultsStreamPublisher {
  /** Per-election listener registry. */
  private readonly listeners = new Map<string, Set<ResultsStreamListener>>();

  /**
   * Broadcasts `view` as the latest snapshot for `electionId` to every current
   * subscriber. A throwing listener is isolated (logged-and-ignored) so it never
   * blocks the rest of the fan-out.
   */
  publish(electionId: string, view: PublicResultsView): void {
    const set = this.listeners.get(electionId);
    if (set === undefined) {
      return;
    }
    // Snapshot the set so a listener that unsubscribes during dispatch is safe.
    for (const listener of [...set]) {
      try {
        listener(view);
      } catch {
        // Isolate a faulty subscriber — one bad listener never blocks the fan-out.
      }
    }
  }

  /**
   * Subscribes `listener` to `electionId`'s snapshot stream. Returns a
   * {@link Subscription} whose `unsubscribe()` removes the listener (and prunes
   * the now-empty election entry). `unsubscribe` is idempotent.
   */
  subscribe(electionId: string, listener: ResultsStreamListener): Subscription {
    const set = this.listeners.get(electionId) ?? new Set<ResultsStreamListener>();
    set.add(listener);
    this.listeners.set(electionId, set);

    return {
      unsubscribe: (): void => {
        const current = this.listeners.get(electionId);
        if (current === undefined) {
          return;
        }
        current.delete(listener);
        if (current.size === 0) {
          this.listeners.delete(electionId);
        }
      },
    };
  }

  /** Number of listeners currently subscribed to `electionId` (diagnostics / tests). */
  listenerCount(electionId: string): number {
    return this.listeners.get(electionId)?.size ?? 0;
  }
}
