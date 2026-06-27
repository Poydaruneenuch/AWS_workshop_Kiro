/**
 * SubscribeResultsStream — backs the public SSE endpoint (US-022.1 / US-022.3).
 * Thin orchestration: returns the CURRENT snapshot (cache-aside: cache → durable
 * store) plus a live {@link Subscription} to the election's snapshot stream so
 * the controller can emit the initial `results` event and then push every
 * subsequent refresh.
 *
 * The snapshot may be `null` when results are not published yet — the SSE
 * connection stays open and the controller simply waits for the first refresh
 * (no pre-publication data is revealed, D3-8). No fail-closed error here: an
 * open, empty stream is a valid state.
 *
 * Pure TypeScript — no framework / IO imports.
 */
import type { Subscription } from "@election/shared-types";

import type { PublicResultsView } from "../../domain";
import type {
  ResultsProjectionCache,
  ResultsProjectionRepository,
  ResultsStreamListener,
  ResultsStreamPublisher,
} from "../ports";

/** Request to open a results stream subscription for an election. */
export interface SubscribeResultsStreamRequest {
  /** Election whose snapshot stream to subscribe to. */
  readonly electionId: string;
  /** Listener invoked with each refreshed snapshot (the SSE writer). */
  readonly listener: ResultsStreamListener;
}

/** Result of opening a results stream subscription. */
export interface SubscribeResultsStreamResult {
  /** Current snapshot to emit immediately, or `null` if not published yet. */
  readonly snapshot: PublicResultsView | null;
  /** Handle to cancel the subscription (on SSE disconnect). */
  readonly subscription: Subscription;
}

/** Collaborators required by {@link SubscribeResultsStream}. */
export interface SubscribeResultsStreamDeps {
  /** Cache-aside tier (read first for the initial snapshot). */
  readonly cache: ResultsProjectionCache;
  /** Durable projection store (read on a cache miss). */
  readonly repository: ResultsProjectionRepository;
  /** Broadcast tier the listener subscribes to. */
  readonly publisher: ResultsStreamPublisher;
}

/** Use case: open an SSE subscription with the current snapshot (US-022.3). */
export class SubscribeResultsStream {
  constructor(private readonly deps: SubscribeResultsStreamDeps) {}

  async execute(
    request: SubscribeResultsStreamRequest,
  ): Promise<SubscribeResultsStreamResult> {
    const { electionId, listener } = request;

    // Current snapshot via cache-aside (cache → durable); null = not published.
    const cached = await this.deps.cache.get(electionId);
    const snapshot = cached ?? (await this.deps.repository.findByElection(electionId));

    // Subscribe AFTER reading the snapshot so the caller controls ordering.
    const subscription = this.deps.publisher.subscribe(electionId, listener);

    return { snapshot, subscription };
  }
}
