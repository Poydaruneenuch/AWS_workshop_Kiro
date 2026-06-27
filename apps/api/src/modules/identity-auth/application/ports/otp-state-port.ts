/**
 * OtpStatePort — unit-local application port for the ephemeral OTP-challenge
 * state of an authentication flow.
 *
 * Backed in production by Redis (TTL ~5 min, components.md / data-model.md); the
 * application layer programs against this interface only — the adapter lives in
 * infrastructure (Phase 3). The port also carries the (sessionId, subject)
 * binding so {@link VerifyOtp} can reconstruct the {@link AuthSession} for an
 * incoming `otpRef` without a separate session store.
 *
 * Single-use semantics (correctness.md P-IA2): once an `otpRef` is `consume`d
 * (on successful verification or expiry), it is invalidated — a subsequent
 * `get`/`consume` MUST NOT return an active challenge, so the same OTP can never
 * verify twice.
 *
 * Pure TypeScript — no framework / IO imports.
 */

/** The ephemeral state stored for an issued OTP challenge. */
export interface OtpChallengeState {
  /** The authentication session this challenge belongs to. */
  readonly sessionId: string;
  /** The verified OIDC subject (`sub`) the OTP was sent to. */
  readonly subject: string;
  /** When the OTP challenge expires (ISO-8601). */
  readonly expiresAt: string;
  /** Delivery channel the OTP was sent on. */
  readonly channel: string;
}

/** Outcome of {@link OtpStatePort.consume}. Discriminated on `status`. */
export type OtpConsumeResult =
  | {
      /** The challenge was present and active; it is now invalidated. */
      readonly status: "consumed";
      /** The state captured at consume time. */
      readonly state: OtpChallengeState;
    }
  | {
      /** No active challenge for the ref (unknown, expired, or already consumed). */
      readonly status: "not_found";
    };

/**
 * Ephemeral OTP-challenge state store with single-use consume semantics.
 */
export interface OtpStatePort {
  /**
   * Stores (or replaces) the challenge state for `otpRef`. Adapters apply a TTL
   * derived from {@link OtpChallengeState.expiresAt}.
   */
  put(otpRef: string, state: OtpChallengeState): Promise<void>;

  /**
   * Reads the active challenge state for `otpRef` without invalidating it.
   * Returns `null` when absent / already consumed.
   */
  get(otpRef: string): Promise<OtpChallengeState | null>;

  /**
   * Atomically fetches and invalidates the challenge for `otpRef`
   * (single-use). A second consume of the same ref yields `not_found`.
   */
  consume(otpRef: string): Promise<OtpConsumeResult>;
}
