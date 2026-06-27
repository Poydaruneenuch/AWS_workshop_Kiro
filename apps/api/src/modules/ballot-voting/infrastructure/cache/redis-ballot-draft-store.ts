/**
 * RedisBallotDraftStore — infrastructure adapter implementing
 * {@link BallotDraftPort} (US-008, decision D3-2).
 *
 * Stores a voter's *draft* selections (the per-ballot {@link BallotChoice}s)
 * in Redis under a short TTL (~15 minutes), keyed by `ballotSessionId`
 * (data-model.md → `bv:draft:{ballotSessionId}`). Drafts are ephemeral and
 * mutable: `save` overwrites (and refreshes the TTL), confirming a ballot
 * deletes the draft, and an abandoned draft simply expires.
 *
 * Backed by the foundation {@link CacheStore} (Redis) rather than a raw ioredis
 * client, so JSON encoding/decoding and the `DependencyUnavailableError`
 * mapping are inherited — and the adapter stays decoupled from the concrete
 * Redis client (mirrors voter-registration's RedisEligibilityCache).
 *
 * Outbound adapter — framework / IO is allowed here; the application layer
 * depends only on the {@link BallotDraftPort} interface.
 */
import type { CacheStore } from "@election/shared-types";

import { BallotKind, isBallotKind } from "../../domain";
import type {
  BallotChoice,
  BallotDraft,
  BallotDraftPort,
} from "../../application/ports";

/** Default draft TTL in seconds (~15 minutes, D3-2). */
export const DEFAULT_DRAFT_TTL_SECONDS = 900;

/** Redis key prefix for draft selections (data-model.md). */
export const DRAFT_KEY_PREFIX = "bv:draft:";

/** Construction options for {@link RedisBallotDraftStore}. */
export interface RedisBallotDraftStoreOptions {
  /** TTL applied to stored drafts, in seconds (default 900 = 15 min). */
  readonly ttlSeconds?: number;
  /** Key prefix (default `bv:draft:`). */
  readonly keyPrefix?: string;
}

/**
 * The exact shape persisted in Redis. The `ballotSessionId` is the key, so only
 * the choices and the save timestamp are stored; the draft is reconstructed on
 * read. Declared explicitly to document precisely what leaves the process.
 */
interface StoredDraft {
  readonly choices: readonly BallotChoice[];
  readonly savedAt: string;
}

export class RedisBallotDraftStore implements BallotDraftPort {
  private readonly ttlSeconds: number;
  private readonly keyPrefix: string;

  constructor(
    private readonly cache: CacheStore,
    options: RedisBallotDraftStoreOptions = {},
  ) {
    this.ttlSeconds = options.ttlSeconds ?? DEFAULT_DRAFT_TTL_SECONDS;
    this.keyPrefix = options.keyPrefix ?? DRAFT_KEY_PREFIX;
  }

  /** {@inheritDoc BallotDraftPort.save} */
  async save(draft: BallotDraft): Promise<void> {
    await this.cache.set<StoredDraft>(
      this.keyOf(draft.ballotSessionId),
      this.toStored(draft),
      { ttlSeconds: this.ttlSeconds },
    );
  }

  /** {@inheritDoc BallotDraftPort.get} */
  async get(ballotSessionId: string): Promise<BallotDraft | null> {
    const stored = await this.cache.get<StoredDraft>(this.keyOf(ballotSessionId));
    if (stored === null) {
      return null;
    }
    return this.fromStored(ballotSessionId, stored);
  }

  /** {@inheritDoc BallotDraftPort.delete} */
  async delete(ballotSessionId: string): Promise<void> {
    await this.cache.delete(this.keyOf(ballotSessionId));
  }

  /** Builds the namespaced Redis key for a ballot session. */
  private keyOf(ballotSessionId: string): string {
    return `${this.keyPrefix}${ballotSessionId}`;
  }

  /** Projects the draft down to the minimal stored shape (key omitted). */
  private toStored(draft: BallotDraft): StoredDraft {
    return {
      choices: draft.choices.map((choice) => this.toStoredChoice(choice)),
      savedAt: draft.savedAt,
    };
  }

  /** Normalises a choice to a plain, frozen-data shape for storage. */
  private toStoredChoice(choice: BallotChoice): BallotChoice {
    return {
      kind: choice.kind,
      candidateIds: [...choice.candidateIds],
      noVote: choice.noVote,
    };
  }

  /**
   * Reconstructs the port value from the stored shape, tolerating bad data
   * (e.g. a value written by an older/foreign writer): an unparseable draft is
   * treated as absent so callers fall back to a fresh draft.
   */
  private fromStored(
    ballotSessionId: string,
    stored: StoredDraft,
  ): BallotDraft | null {
    if (!Array.isArray(stored.choices) || typeof stored.savedAt !== "string") {
      return null;
    }
    const choices: BallotChoice[] = [];
    for (const raw of stored.choices) {
      const choice = this.fromStoredChoice(raw);
      if (choice === null) {
        return null;
      }
      choices.push(choice);
    }
    return { ballotSessionId, choices, savedAt: stored.savedAt };
  }

  /** Validates and rebuilds a single stored choice, or `null` when invalid. */
  private fromStoredChoice(raw: unknown): BallotChoice | null {
    if (typeof raw !== "object" || raw === null) {
      return null;
    }
    const candidate = raw as {
      kind?: unknown;
      candidateIds?: unknown;
      noVote?: unknown;
    };
    if (!isBallotKind(candidate.kind)) {
      return null;
    }
    if (
      !Array.isArray(candidate.candidateIds) ||
      !candidate.candidateIds.every((id) => typeof id === "string")
    ) {
      return null;
    }
    if (typeof candidate.noVote !== "boolean") {
      return null;
    }
    return {
      kind: candidate.kind as BallotKind,
      candidateIds: candidate.candidateIds as string[],
      noVote: candidate.noVote,
    };
  }
}
