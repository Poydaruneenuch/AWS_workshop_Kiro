/**
 * VerifyOtp — use case backing `POST /api/v1/auth/otp/verify`.
 *
 * Verifies a submitted OTP for an OTP_SENT session, applying the pure
 * {@link LockoutPolicy} over the persisted {@link LockoutStatePort} counter and
 * enforcing OTP single-use via {@link OtpStatePort} (correctness.md P-IA2). On
 * success it completes authentication, issues a session via
 * {@link SessionIssuerPort}, publishes domain events (EventBus), and records an
 * audit entry (AuditWriter).
 *
 * Returns a discriminated outcome — authenticated | invalid | locked | expired —
 * within a {@link Result}; a provider outage yields a {@link DependencyUnavailableError}.
 *
 * Orchestration only: depends solely on ports + the domain. Pure TypeScript —
 * no framework / IO imports.
 */

import type { AuditWriter, Clock, DigitalIdPort, EventBus } from "@election/shared-types";
import { ActorType } from "@election/shared-types";

import { AppError, Result, ok, err } from "../../../../core/domain";
import { DependencyUnavailableError, Role } from "../../../../core/domain";
import {
  AttemptCount,
  AuthSession,
  LockState,
  LockoutPolicy,
  OtpChallengeRef,
  Subject,
} from "../../domain";
import type { LockoutState } from "../../domain";
import type { LockoutStatePort, OtpStatePort, SessionIssuerPort } from "../ports";
import { toEventEnvelope } from "../support/event-envelope";

/** Request to verify a submitted OTP code for a session. */
export interface VerifyOtpRequest {
  /** The authentication session (from {@link StartIdentityVerification}). */
  readonly sessionId: string;
  /** The OTP reference issued by {@link RequestOtp}. */
  readonly otpRef: string;
  /** The OTP code entered by the user. */
  readonly code: string;
}

/** Discriminated outcome of an OTP verification attempt. */
export type VerifyOtpOutcome =
  | {
      /** OTP verified — a session credential was issued. */
      readonly status: "authenticated";
      /** The signed internal session token (Bearer). */
      readonly accessToken: string;
      /** Token lifetime in seconds. */
      readonly expiresIn: number;
      /** The authenticated subject (`sub`). */
      readonly subject: string;
      /** The role granted to the session. */
      readonly role: Role;
    }
  | {
      /** OTP code was incorrect; the account is not (yet) locked. */
      readonly status: "invalid";
      /** Attempts remaining before the account locks. */
      readonly remainingAttempts: number;
    }
  | {
      /** The account is locked due to repeated failures. */
      readonly status: "locked";
      /** When the lock lifts (ISO-8601). */
      readonly lockedUntil: string;
    }
  | {
      /** The OTP reference is unknown, expired, or already used. */
      readonly status: "expired";
    };

/** Collaborators required by {@link VerifyOtp}. */
export interface VerifyOtpDeps {
  readonly digitalId: DigitalIdPort;
  readonly otpState: OtpStatePort;
  readonly lockoutState: LockoutStatePort;
  readonly sessionIssuer: SessionIssuerPort;
  readonly eventBus: EventBus;
  readonly auditWriter: AuditWriter;
  readonly clock: Clock;
  /** Pure lockout decision policy (defaults to the standard 5-in/15-min policy). */
  readonly lockoutPolicy?: LockoutPolicy;
}

/** Use case: verify an OTP, apply lockout, and issue a session on success. */
export class VerifyOtp {
  private readonly lockoutPolicy: LockoutPolicy;

  constructor(private readonly deps: VerifyOtpDeps) {
    this.lockoutPolicy = deps.lockoutPolicy ?? new LockoutPolicy();
  }

  async execute(request: VerifyOtpRequest): Promise<Result<VerifyOtpOutcome, AppError>> {
    const now = this.deps.clock.now();

    // (1) Single-use guard: an unknown / already-consumed ref cannot verify.
    const challenge = await this.deps.otpState.get(request.otpRef);
    if (challenge === null) {
      return ok({ status: "expired" });
    }

    // (2) Expired challenge — invalidate and report gone.
    if (Date.parse(challenge.expiresAt) <= now.getTime()) {
      await this.deps.otpState.consume(request.otpRef);
      return ok({ status: "expired" });
    }

    const subjectResult = Subject.create(challenge.subject);
    if (subjectResult.isErr()) {
      return err(subjectResult.error);
    }
    const subject = subjectResult.value;

    // (3) Already locked? Reject without consuming the OTP (monotonic, P-IA1).
    const snapshot = await this.deps.lockoutState.read(subject.value);
    const priorState = this.toLockoutState(snapshot);
    if (priorState.lockState.isLocked(now)) {
      return ok({ status: "locked", lockedUntil: snapshot.lockedUntil as string });
    }

    // (4) Ask the provider to verify the submitted code.
    const result = await this.deps.digitalId.verifyOtp({ otpRef: request.otpRef, code: request.code });

    switch (result.status) {
      case "unavailable":
        return err(
          new DependencyUnavailableError("ผู้ให้บริการ OTP ไม่พร้อมใช้งาน กรุณาลองใหม่ภายหลัง", {
            details: { retryable: result.retryable },
          }),
        );

      case "verified":
        return this.onVerified(request, subject, now);

      case "expired":
        await this.deps.otpState.consume(request.otpRef);
        return ok({ status: "expired" });

      case "locked":
        return this.onProviderLocked(request, subject, snapshot.attemptCount, result.lockedUntil, now);

      case "invalid":
        return this.onInvalid(request, subject, priorState, now);
    }
  }

  /** Handles a correct OTP: consume (single-use), complete auth, issue session. */
  private async onVerified(
    request: VerifyOtpRequest,
    subject: Subject,
    now: Date,
  ): Promise<Result<VerifyOtpOutcome, AppError>> {
    // Single-use: invalidate the ref so the same OTP can never verify twice.
    await this.deps.otpState.consume(request.otpRef);

    const sessionResult = this.reconstructOtpSentSession(request, subject, now, 0);
    if (sessionResult.isErr()) {
      return err(sessionResult.error);
    }
    const session = sessionResult.value;

    const completed = session.completeAuthentication(now);
    if (completed.isErr()) {
      return err(completed.error);
    }

    const issued = await this.deps.sessionIssuer.issueSession({ sub: subject.value, role: Role.VOTER });

    await this.publish(session);
    await this.deps.auditWriter.record({
      actorType: ActorType.VOTER,
      action: "OtpVerified",
      entityRef: request.sessionId,
      metadata: { subject: subject.value },
    });

    return ok({
      status: "authenticated",
      accessToken: issued.accessToken,
      expiresIn: issued.expiresIn,
      subject: subject.value,
      role: Role.VOTER,
    });
  }

  /** Handles an incorrect OTP: persist the failure and lock if the policy says so. */
  private async onInvalid(
    request: VerifyOtpRequest,
    subject: Subject,
    priorState: LockoutState,
    now: Date,
  ): Promise<Result<VerifyOtpOutcome, AppError>> {
    const decision = this.lockoutPolicy.evaluate(priorState, false, now);
    const updated = await this.deps.lockoutState.increment(subject.value);

    if (decision.locked && decision.lockedUntil !== undefined) {
      const lockedUntilIso = decision.lockedUntil.toISOString();
      await this.deps.lockoutState.lock(subject.value, lockedUntilIso);

      const sessionResult = this.reconstructOtpSentSession(request, subject, now, updated.attemptCount);
      if (sessionResult.isErr()) {
        return err(sessionResult.error);
      }
      const session = sessionResult.value;
      const locked = session.lock(decision.lockedUntil, now);
      if (locked.isErr()) {
        return err(locked.error);
      }

      await this.publish(session);
      await this.deps.auditWriter.record({
        actorType: ActorType.VOTER,
        action: "AccountLocked",
        entityRef: request.sessionId,
        metadata: { subject: subject.value, attemptCount: updated.attemptCount, lockedUntil: lockedUntilIso },
      });

      return ok({ status: "locked", lockedUntil: lockedUntilIso });
    }

    const remainingAttempts = Math.max(0, this.lockoutPolicy.threshold - updated.attemptCount);
    await this.deps.auditWriter.record({
      actorType: ActorType.VOTER,
      action: "OtpVerifyFailed",
      entityRef: request.sessionId,
      metadata: { subject: subject.value, remainingAttempts },
    });

    return ok({ status: "invalid", remainingAttempts });
  }

  /** Handles the provider reporting an already-locked subject. */
  private async onProviderLocked(
    request: VerifyOtpRequest,
    subject: Subject,
    priorAttemptCount: number,
    lockedUntilIso: string,
    now: Date,
  ): Promise<Result<VerifyOtpOutcome, AppError>> {
    await this.deps.lockoutState.lock(subject.value, lockedUntilIso);

    const sessionResult = this.reconstructOtpSentSession(request, subject, now, priorAttemptCount);
    if (sessionResult.isErr()) {
      return err(sessionResult.error);
    }
    const session = sessionResult.value;
    const locked = session.lock(new Date(Date.parse(lockedUntilIso)), now);
    if (locked.isErr()) {
      return err(locked.error);
    }

    await this.publish(session);
    await this.deps.auditWriter.record({
      actorType: ActorType.VOTER,
      action: "AccountLocked",
      entityRef: request.sessionId,
      metadata: { subject: subject.value, lockedUntil: lockedUntilIso },
    });

    return ok({ status: "locked", lockedUntil: lockedUntilIso });
  }

  /**
   * Reconstructs an {@link AuthSession} in OTP_SENT state (the only state in
   * which OTP verification is valid), seeding `failedAttempts` accumulated
   * failures so a subsequent `lock` records an accurate attempt count.
   * Identity-verification / OTP-sent events are cleared (already emitted earlier).
   */
  private reconstructOtpSentSession(
    request: VerifyOtpRequest,
    subject: Subject,
    now: Date,
    failedAttempts: number,
  ): Result<AuthSession, AppError> {
    const otpRefResult = OtpChallengeRef.create(request.otpRef);
    if (otpRefResult.isErr()) {
      return err(otpRefResult.error);
    }

    const session = AuthSession.start(request.sessionId, subject);
    const verified = session.verifyIdentity(now);
    if (verified.isErr()) {
      return err(verified.error);
    }
    const marked = session.markOtpSent(otpRefResult.value);
    if (marked.isErr()) {
      return err(marked.error);
    }
    for (let i = 0; i < failedAttempts; i += 1) {
      const recorded = session.recordFailedAttempt();
      if (recorded.isErr()) {
        return err(recorded.error);
      }
    }
    session.clearDomainEvents();
    return ok(session);
  }

  /** Publishes all events recorded by the aggregate via the EventBus. */
  private async publish(session: AuthSession): Promise<void> {
    for (const event of session.pullDomainEvents()) {
      await this.deps.eventBus.publish(toEventEnvelope(event));
    }
  }

  /** Builds a domain {@link LockoutState} from a persisted snapshot. */
  private toLockoutState(snapshot: { attemptCount: number; lockedUntil: string | null }): LockoutState {
    const attempt = AttemptCount.create(Math.max(0, snapshot.attemptCount)).unwrapOr(AttemptCount.zero());
    const lockState =
      snapshot.lockedUntil === null
        ? LockState.unlocked()
        : LockState.lockedUntil(new Date(Date.parse(snapshot.lockedUntil)));
    return { attemptCount: attempt, lockState };
  }
}
