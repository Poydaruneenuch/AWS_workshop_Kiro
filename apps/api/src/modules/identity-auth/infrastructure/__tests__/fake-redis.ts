/**
 * FakeRedis — minimal in-memory test double for the subset of the ioredis
 * `Redis` surface used by the identity-auth Redis adapters
 * (`get`, `set` with `PX`, `getdel`, `incr`, `expire`).
 *
 * Deterministic and framework-free: it does not auto-expire keys (tests do not
 * advance wall-clock time) but records the TTL applied to each key so adapter
 * TTL behaviour can be asserted. Test-only — keeps Phase 3 light/unit-level
 * (heavy Testcontainers integration is Phase 5).
 */

import type { Redis } from "ioredis";

/** A recorded TTL application for a key. */
export interface RecordedTtl {
  /** TTL unit as applied by the adapter. */
  readonly unit: "PX" | "EX";
  /** TTL magnitude (milliseconds for PX, seconds for EX). */
  readonly value: number;
}

export class FakeRedis {
  private readonly store = new Map<string, string>();
  /** Last TTL applied per key (for assertions). */
  readonly ttls = new Map<string, RecordedTtl>();

  async get(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }

  /** Supports `set(key, value)` and `set(key, value, 'PX'|'EX', ttl)`. */
  async set(
    key: string,
    value: string,
    unit?: "PX" | "EX",
    ttl?: number,
  ): Promise<"OK"> {
    this.store.set(key, value);
    if (unit !== undefined && ttl !== undefined) {
      this.ttls.set(key, { unit, value: ttl });
    }
    return "OK";
  }

  /** Atomic GET+DEL — returns the value (or null) and removes the key. */
  async getdel(key: string): Promise<string | null> {
    const value = this.store.get(key) ?? null;
    this.store.delete(key);
    return value;
  }

  async incr(key: string): Promise<number> {
    const current = Number.parseInt(this.store.get(key) ?? "0", 10);
    const next = (Number.isNaN(current) ? 0 : current) + 1;
    this.store.set(key, String(next));
    return next;
  }

  async expire(key: string, seconds: number): Promise<number> {
    if (!this.store.has(key)) {
      return 0;
    }
    this.ttls.set(key, { unit: "EX", value: seconds });
    return 1;
  }

  /** Test helper: raw stored value (bypassing the async API). */
  peek(key: string): string | undefined {
    return this.store.get(key);
  }

  /** Test helper: does a key currently exist? */
  exists(key: string): boolean {
    return this.store.has(key);
  }

  /** Cast to the ioredis `Redis` type for adapter construction in tests. */
  asRedis(): Redis {
    return this as unknown as Redis;
  }
}
