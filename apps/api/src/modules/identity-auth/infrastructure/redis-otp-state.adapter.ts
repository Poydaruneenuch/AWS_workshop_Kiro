/**
 * RedisOtpStateAdapter — Redis (ioredis) implementation of {@link OtpStatePort}
 * (modules/identity-auth/infrastructure).
 *
 * Stores the ephemeral OTP-challenge state under `auth:otp:{otpRef}` with a TTL
 * derived from {@link OtpChallengeState.expiresAt} (~5 min per data-model.md), so
 * a challenge auto-expires even if it is never explicitly consumed. The
 * single-use guarantee (correctness.md P-IA2) is enforced by `consume`, which is
 * an **atomic GET+DEL** (`GETDEL`): the value is returned and the key removed in
 * one round trip, so a second `consume`/`get` of the same ref can never observe
 * an active challenge.
 *
 * Outbound adapter — IO is allowed here; the domain/application layers stay pure
 * and depend only on the port interface. The OTP code itself is never stored
 * (it lives on the provider side); only the (sessionId, subject, channel,
 * expiresAt) binding is persisted (PDPA — no surplus PII).
 */
import type { Clock } from "@election/shared-types";
import type { Redis } from "ioredis";

import type {
  OtpChallengeState,
  OtpConsumeResult,
  OtpStatePort,
} from "../application/ports";

/** Redis key prefix for OTP-challenge state (data-model.md). */
const OTP_KEY_PREFIX = "auth:otp:";

/** Floor applied to a derived TTL so a just-issued challenge is always stored. */
const MIN_TTL_MS = 1_000;

/** Construction options for {@link RedisOtpStateAdapter}. */
export interface RedisOtpStateAdapterOptions {
  /** Override the key prefix (defaults to `auth:otp:`). */
  readonly keyPrefix?: string;
}

export class RedisOtpStateAdapter implements OtpStatePort {
  private readonly keyPrefix: string;

  constructor(
    private readonly redis: Redis,
    private readonly clock: Clock,
    options: RedisOtpStateAdapterOptions = {},
  ) {
    this.keyPrefix = options.keyPrefix ?? OTP_KEY_PREFIX;
  }

  async put(otpRef: string, state: OtpChallengeState): Promise<void> {
    const ttlMs = this.deriveTtlMs(state.expiresAt);
    await this.redis.set(this.key(otpRef), JSON.stringify(state), "PX", ttlMs);
  }

  async get(otpRef: string): Promise<OtpChallengeState | null> {
    const raw = await this.redis.get(this.key(otpRef));
    return raw === null ? null : this.decode(raw);
  }

  async consume(otpRef: string): Promise<OtpConsumeResult> {
    // Atomic GET+DEL: fetch and invalidate in a single round trip (single-use).
    const raw = await this.redis.getdel(this.key(otpRef));
    if (raw === null) {
      return { status: "not_found" };
    }
    return { status: "consumed", state: this.decode(raw) };
  }

  /** Builds the namespaced Redis key for an `otpRef`. */
  private key(otpRef: string): string {
    return `${this.keyPrefix}${otpRef}`;
  }

  /** Milliseconds until `expiresAt`, floored to {@link MIN_TTL_MS}. */
  private deriveTtlMs(expiresAt: string): number {
    const remaining = Date.parse(expiresAt) - this.clock.nowMs();
    return Math.max(MIN_TTL_MS, remaining);
  }

  private decode(raw: string): OtpChallengeState {
    return JSON.parse(raw) as OtpChallengeState;
  }
}
