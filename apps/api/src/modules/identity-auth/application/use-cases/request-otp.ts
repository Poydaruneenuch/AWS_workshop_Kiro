/**
 * RequestOtp — use case backing `POST /api/v1/auth/otp/send`.
 *
 * Sends a one-time passcode to an identity-verified subject via
 * {@link DigitalIdPort.sendOtp}, stores the issued {@link OtpChallengeRef} state
 * in {@link OtpStatePort} (the bridge {@link VerifyOtp} later consumes), and
 * advances the {@link AuthSession} IDENTITY_VERIFIED → OTP_SENT.
 *
 * Orchestration only: depends solely on ports + the domain. Pure TypeScript —
 * no framework / IO imports.
 */

import type {
  AuditWriter,
  Clock,
  DigitalIdOtpChannel,
  DigitalIdPort,
  EventBus,
} from "@election/shared-types";
import { ActorType } from "@election/shared-types";

import { AppError, Result, ok, err } from "../../../../core/domain";
import { ConflictError, DependencyUnavailableError } from "../../../../core/domain";
import { AuthSession, AuthSessionState, OtpChallengeRef, Subject } from "../../domain";
import type { OtpStatePort } from "../ports";

/** Request to send an OTP for an identity-verified session. */
export interface RequestOtpRequest {
  /** The authentication session (from {@link StartIdentityVerification}). */
  readonly sessionId: string;
  /** The verified OIDC subject (`sub`) carried forward from identity verification. */
  readonly subject: string;
  /** Preferred delivery channel; the provider may fall back to its default. */
  readonly channel?: DigitalIdOtpChannel;
}

/** Result of a successful OTP dispatch. */
export interface RequestOtpResult {
  /** The session identifier (echoes the request). */
  readonly sessionId: string;
  /** Opaque reference correlating the later {@link VerifyOtp}. */
  readonly otpRef: string;
  /** When the OTP expires (ISO-8601). */
  readonly expiresAt: string;
  /** Channel the OTP was delivered on. */
  readonly channel: DigitalIdOtpChannel;
  /** The resulting flow state (always OTP_SENT on success). */
  readonly status: AuthSessionState;
}

/** Collaborators required by {@link RequestOtp}. */
export interface RequestOtpDeps {
  readonly digitalId: DigitalIdPort;
  readonly otpState: OtpStatePort;
  readonly eventBus: EventBus;
  readonly auditWriter: AuditWriter;
  readonly clock: Clock;
}

/** Use case: dispatch an OTP and record its challenge state. */
export class RequestOtp {
  constructor(private readonly deps: RequestOtpDeps) {}

  async execute(request: RequestOtpRequest): Promise<Result<RequestOtpResult, AppError>> {
    const subjectResult = Subject.create(request.subject);
    if (subjectResult.isErr()) {
      return err(subjectResult.error);
    }
    const subject = subjectResult.value;

    const outcome = await this.deps.digitalId.sendOtp({
      subject: subject.value,
      ...(request.channel === undefined ? {} : { channel: request.channel }),
    });

    if (outcome.status === "unavailable") {
      return err(
        new DependencyUnavailableError("ผู้ให้บริการ OTP ไม่พร้อมใช้งาน กรุณาลองใหม่ภายหลัง", {
          details: { retryable: outcome.retryable },
        }),
      );
    }

    if (outcome.status === "rate_limited") {
      return err(
        new ConflictError("ขอรหัส OTP ถี่เกินไป กรุณารอสักครู่", {
          details: { retryAfterSeconds: outcome.retryAfterSeconds },
        }),
      );
    }

    const otpRefResult = OtpChallengeRef.create(outcome.otpRef);
    if (otpRefResult.isErr()) {
      return err(otpRefResult.error);
    }
    const otpRef = otpRefResult.value;

    // Reconstruct the session in IDENTITY_VERIFIED, then advance to OTP_SENT.
    const now = this.deps.clock.now();
    const session = AuthSession.start(request.sessionId, subject);
    const verified = session.verifyIdentity(now);
    if (verified.isErr()) {
      return err(verified.error);
    }
    session.clearDomainEvents();

    const marked = session.markOtpSent(otpRef);
    if (marked.isErr()) {
      return err(marked.error);
    }

    await this.deps.otpState.put(otpRef.value, {
      sessionId: request.sessionId,
      subject: subject.value,
      expiresAt: outcome.expiresAt,
      channel: outcome.channel,
    });

    await this.deps.auditWriter.record({
      actorType: ActorType.VOTER,
      action: "OtpRequested",
      entityRef: request.sessionId,
      metadata: { subject: subject.value, channel: outcome.channel },
    });

    return ok({
      sessionId: request.sessionId,
      otpRef: otpRef.value,
      expiresAt: outcome.expiresAt,
      channel: outcome.channel,
      status: session.state,
    });
  }
}
