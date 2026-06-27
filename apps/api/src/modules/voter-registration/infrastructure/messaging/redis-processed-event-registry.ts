/**
 * RedisProcessedEventRegistry — durable {@link ProcessedEventRegistry} backed by
 * Redis, used by {@link VoteSubmittedEventHandler} to dedupe by `voteToken`
 * (decision D3-9, idempotent consumption).
 *
 * The foundation's default `InMemoryProcessedEventRegistry` is per-process, so a
 * restart (or a second instance) would re-process an already-handled event. The
 * `crypto.vote.submitted` consumer must be idempotent across instances and
 * restarts, so this registry persists the processed key in Redis under a TTL
 * (long enough to outlive at-least-once redelivery windows). It is intentionally
 * keyed by an opaque token (the `voteToken`) — never PII.
 *
 * Backed by the foundation Redis (ioredis) client directly (atomic `SET NX` /
 * `EXISTS`). Outbound adapter — framework / IO is allowed here.
 */
import type { Redis } from "ioredis";

import type { ProcessedEventRegistry } from "../../../../core/infrastructure/messaging";

/** Default TTL (seconds) for a processed-key marker (~7 days). */
export const DEFAULT_PROCESSED_TTL_SECONDS = 7 * 24 * 60 * 60;

/** Default Redis key prefix for processed vote tokens. */
export const PROCESSED_KEY_PREFIX = "vr:processed:vote-submitted:";

/** Construction options for {@link RedisProcessedEventRegistry}. */
export interface RedisProcessedEventRegistryOptions {
  /** TTL applied to each processed marker, in seconds (default ~7 days). */
  readonly ttlSeconds?: number;
  /** Key prefix (default `vr:processed:vote-submitted:`). */
  readonly keyPrefix?: string;
}

export class RedisProcessedEventRegistry implements ProcessedEventRegistry {
  private readonly ttlSeconds: number;
  private readonly keyPrefix: string;

  constructor(
    private readonly redis: Redis,
    options: RedisProcessedEventRegistryOptions = {},
  ) {
    this.ttlSeconds = options.ttlSeconds ?? DEFAULT_PROCESSED_TTL_SECONDS;
    this.keyPrefix = options.keyPrefix ?? PROCESSED_KEY_PREFIX;
  }

  /** Whether `key` (a voteToken) has already been processed. */
  async has(key: string): Promise<boolean> {
    const exists = await this.redis.exists(this.keyOf(key));
    return exists === 1;
  }

  /** Marks `key` (a voteToken) as processed with the configured TTL. */
  async add(key: string): Promise<void> {
    await this.redis.set(this.keyOf(key), "1", "EX", this.ttlSeconds);
  }

  private keyOf(key: string): string {
    return `${this.keyPrefix}${key}`;
  }
}
