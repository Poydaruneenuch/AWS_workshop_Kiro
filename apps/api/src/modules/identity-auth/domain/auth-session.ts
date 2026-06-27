/**
 * AuthSession — aggregate root for the authentication flow.
 *
 * State machine (auth-session-state.ts):
 *   PENDING_IDENTITY → IDENTITY_VERIFIED → OTP_SENT → AUTHENTICATED | LOCKED
 *
 * Transitions are total and return {@link Result}; invalid transitions yield a
 * {@link ConflictError} instead of throwing. Successful transitions record
 * domain events pulled by the infrastructure layer (transactional outbox).
 *
 * Pure TypeScript — no framework / IO imports.
 */

import { AggregateRoot } from "../../../core/domain";
import { Result, ok, err } from "../../../core/domain";
import { AppError } from "../../../core/domain";

import { AuthSessionState } from "./auth-session-state";
import { InvalidAuthTransitionError } from "./errors";
import {
  VoterIdentityVerifiedEvent,
  VoterOtpVerifiedEvent,
  VoterAccountLockedEvent,
} from "./events";
import { AttemptCount } from "./value-objects/attempt-count";
import { LockState } from "./value-objects/lock-state";
import { OtpChallengeRef } from "./value-objects/otp-challenge-ref";
import { Subject } from "./value-objects/subject";

/** Aggregate root tracking a single authentication attempt's lifecycle. */
export class AuthSession extends AggregateRoot<string> {
  private _state: AuthSessionState;
  private readonly _subject: Subject;
  private _otpRef: OtpChallengeRef | null;
  private _attemptCount: AttemptCount;
  private _lockState: LockState;

  private constructor(
    sessionId: string,
    subject: Subject,
    state: AuthSessionState,
    otpRef: OtpChallengeRef | null,
    attemptCount: AttemptCount,
    lockState: LockState,
  ) {
    super(sessionId);
    this._subject = subject;
    this._state = state;
    this._otpRef = otpRef;
    this._attemptCount = attemptCount;
    this._lockState = lockState;
  }

  /** Starts a new session in {@link AuthSessionState.PENDING_IDENTITY}. */
  static start(sessionId: string, subject: Subject): AuthSession {
    return new AuthSession(
      sessionId,
      subject,
      AuthSessionState.PENDING_IDENTITY,
      null,
      AttemptCount.zero(),
      LockState.unlocked(),
    );
  }

  /** Current flow state. */
  get state(): AuthSessionState {
    return this._state;
  }

  /** The OIDC subject this session authenticates. */
  get subject(): Subject {
    return this._subject;
  }

  /** The OTP challenge reference, once an OTP has been sent. */
  get otpRef(): OtpChallengeRef | null {
    return this._otpRef;
  }

  /** Accumulated failed-attempt counter. */
  get attemptCount(): AttemptCount {
    return this._attemptCount;
  }

  /** Current lock status. */
  get lockState(): LockState {
    return this._lockState;
  }

  /**
   * PENDING_IDENTITY → IDENTITY_VERIFIED. Records `voter.identity.verified`.
   */
  verifyIdentity(now?: Date): Result<void, AppError> {
    if (this._state !== AuthSessionState.PENDING_IDENTITY) {
      return err(this.invalidTransition("verifyIdentity", AuthSessionState.IDENTITY_VERIFIED));
    }
    this._state = AuthSessionState.IDENTITY_VERIFIED;
    this.addDomainEvent(new VoterIdentityVerifiedEvent(this.id, this._subject.value, now));
    return ok(undefined);
  }

  /**
   * IDENTITY_VERIFIED → OTP_SENT, storing the issued OTP challenge reference.
   * Re-sending while already in OTP_SENT is allowed (e.g. resend) and only
   * updates the reference.
   */
  markOtpSent(otpRef: OtpChallengeRef): Result<void, AppError> {
    if (this._state !== AuthSessionState.IDENTITY_VERIFIED && this._state !== AuthSessionState.OTP_SENT) {
      return err(this.invalidTransition("markOtpSent", AuthSessionState.OTP_SENT));
    }
    this._state = AuthSessionState.OTP_SENT;
    this._otpRef = otpRef;
    return ok(undefined);
  }

  /**
   * Records a failed OTP attempt (only valid in OTP_SENT), incrementing the
   * accumulated counter. Does not itself lock — see {@link AuthSession.lock}.
   */
  recordFailedAttempt(): Result<AttemptCount, AppError> {
    if (this._state !== AuthSessionState.OTP_SENT) {
      return err(this.invalidTransition("recordFailedAttempt", AuthSessionState.OTP_SENT));
    }
    this._attemptCount = this._attemptCount.increment();
    return ok(this._attemptCount);
  }

  /**
   * OTP_SENT → AUTHENTICATED. Records `voter.otp.verified`.
   */
  completeAuthentication(now?: Date): Result<void, AppError> {
    if (this._state !== AuthSessionState.OTP_SENT) {
      return err(this.invalidTransition("completeAuthentication", AuthSessionState.AUTHENTICATED));
    }
    this._state = AuthSessionState.AUTHENTICATED;
    this.addDomainEvent(new VoterOtpVerifiedEvent(this.id, this._subject.value, now));
    return ok(undefined);
  }

  /**
   * → LOCKED (from any non-terminal state). Records `voter.account.locked`.
   * Sets the lock expiry; the accumulated counter is preserved.
   */
  lock(lockedUntil: Date, now?: Date): Result<void, AppError> {
    if (this._state === AuthSessionState.AUTHENTICATED || this._state === AuthSessionState.LOCKED) {
      return err(this.invalidTransition("lock", AuthSessionState.LOCKED));
    }
    this._state = AuthSessionState.LOCKED;
    this._lockState = LockState.lockedUntil(lockedUntil);
    this.addDomainEvent(
      new VoterAccountLockedEvent(this.id, this._subject.value, lockedUntil, this._attemptCount.value, now),
    );
    return ok(undefined);
  }

  /** Whether the session is locked at the instant `now`. */
  isLocked(now: Date): boolean {
    return this._lockState.isLocked(now);
  }

  private invalidTransition(action: string, target: AuthSessionState): InvalidAuthTransitionError {
    return new InvalidAuthTransitionError(`ไม่สามารถ ${action} (→ ${target}) จากสถานะ ${this._state}`, {
      details: { action, from: this._state, to: target },
    });
  }
}
