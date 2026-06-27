/**
 * In-memory port fakes + fixtures for public-dashboard application use-case
 * tests. Deterministic, framework-free doubles for every consumed port:
 *   - {@link InMemoryResultsQuerySource}     — configurable source / `null`
 *   - {@link InMemoryProjectionRepository}   — durable upsert store (by electionId)
 *   - {@link InMemoryProjectionCache}        — cache-aside Map (+ call counters)
 *   - {@link InMemoryStreamPublisher}        — per-election listener fan-out
 *
 * They live under `__tests__` (test-only) and run in the `unit` Vitest project
 * (no IO).
 */
import type { Subscription } from "@election/shared-types";

import type { PublicResultsView, PublishedResultsSource } from "../../domain";
import type {
  ResultsProjectionCache,
  ResultsProjectionRepository,
  ResultsQuerySourcePort,
  ResultsStreamListener,
  ResultsStreamPublisher,
} from "../ports";

export const ELECTION = "election-1";

/** Configurable {@link ResultsQuerySourcePort} (returns a source or `null`). */
export class InMemoryResultsQuerySource implements ResultsQuerySourcePort {
  /** Number of getPublishedResults calls (to assert pulls). */
  calls = 0;

  constructor(private source: PublishedResultsSource | null = null) {}

  setSource(source: PublishedResultsSource | null): void {
    this.source = source;
  }

  async getPublishedResults(_electionId: string): Promise<PublishedResultsSource | null> {
    this.calls += 1;
    return this.source;
  }
}

/** In-memory {@link ResultsProjectionRepository} (upsert by electionId). */
export class InMemoryProjectionRepository implements ResultsProjectionRepository {
  private readonly byElection = new Map<string, PublicResultsView>();
  /** Number of save calls (to assert persistence). */
  saves = 0;

  async findByElection(electionId: string): Promise<PublicResultsView | null> {
    return this.byElection.get(electionId) ?? null;
  }

  async save(view: PublicResultsView): Promise<void> {
    this.byElection.set(view.electionId, view);
    this.saves += 1;
  }

  /** Test helper: seed a projection directly (bypasses the use case). */
  seed(view: PublicResultsView): void {
    this.byElection.set(view.electionId, view);
  }
}

/** In-memory {@link ResultsProjectionCache} (cache-aside Map + counters). */
export class InMemoryProjectionCache implements ResultsProjectionCache {
  private readonly byElection = new Map<string, PublicResultsView>();
  /** Number of get calls. */
  gets = 0;
  /** Number of set (warm) calls. */
  sets = 0;
  /** Number of invalidate calls. */
  invalidations = 0;

  async get(electionId: string): Promise<PublicResultsView | null> {
    this.gets += 1;
    return this.byElection.get(electionId) ?? null;
  }

  async set(electionId: string, view: PublicResultsView): Promise<void> {
    this.byElection.set(electionId, view);
    this.sets += 1;
  }

  async invalidate(electionId: string): Promise<void> {
    this.byElection.delete(electionId);
    this.invalidations += 1;
  }

  /** Test helper: peek without counting a get. */
  peek(electionId: string): PublicResultsView | null {
    return this.byElection.get(electionId) ?? null;
  }
}

/** In-memory {@link ResultsStreamPublisher} (per-election listener fan-out). */
export class InMemoryStreamPublisher implements ResultsStreamPublisher {
  private readonly listeners = new Map<string, Set<ResultsStreamListener>>();
  /** Every snapshot broadcast, in order (to assert publishes). */
  readonly published: { electionId: string; view: PublicResultsView }[] = [];

  publish(electionId: string, view: PublicResultsView): void {
    this.published.push({ electionId, view });
    for (const listener of this.listeners.get(electionId) ?? []) {
      listener(view);
    }
  }

  subscribe(electionId: string, listener: ResultsStreamListener): Subscription {
    const set = this.listeners.get(electionId) ?? new Set<ResultsStreamListener>();
    set.add(listener);
    this.listeners.set(electionId, set);
    return {
      unsubscribe: () => {
        set.delete(listener);
      },
    };
  }

  /** Test helper: how many listeners are currently subscribed to an election. */
  listenerCount(electionId: string): number {
    return this.listeners.get(electionId)?.size ?? 0;
  }
}

/** Builds a minimal, valid {@link PublishedResultsSource} for tests. */
export function buildSource(
  overrides: Partial<PublishedResultsSource> = {},
): PublishedResultsSource {
  return {
    electionId: ELECTION,
    governor: {
      candidates: [
        { candidateId: "G1", number: 1, name: "ก", count: 1200 },
        { candidateId: "G2", number: 2, name: "ข", count: 800 },
      ],
      noVote: 50,
      turnout: 2050,
    },
    districts: [
      {
        districtCode: "BKK-01",
        candidates: [{ candidateId: "C1", number: 1, name: "ค", count: 300 }],
        noVote: 10,
      },
    ],
    verification: { merkleRoot: "abc123" },
    publishedAt: "2026-06-25T18:00:00.000Z",
    ...overrides,
  };
}
