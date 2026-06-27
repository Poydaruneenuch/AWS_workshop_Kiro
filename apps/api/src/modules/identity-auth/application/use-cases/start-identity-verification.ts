/**
 * StartIdentityVerification — use case backing `POST /api/v1/auth/identity/callback`.
 *
 * Exchanges an OIDC authorization code (via {@link DigitalIdPort.verifyIdentity})
 * and, on success, creates an {@link AuthSession} transitioning
 * PENDING_IDENTITY → IDENTITY_VERIFIED. Publishes `voter.identity.verified`
 * (EventBus) and records an audit entry (AuditWriter).
 *
 * Orchestration only: depends solely on ports + the domain. Pure TypeScript —
 * no framework / IO imports.
 */

import type {
  AuditWriter,
  Clock,
  DigitalIdPort,
  DigitalIdVerifyIdentityRequest,
  EventBus,
} from "@election/shared-types";
import { ActorType } from "@election/shared-types";

import { AppError, Result, ok, err } from "../../../../core/domain";
import { UnauthorizedError, DependencyUnavailableError } from "../../../../core/domain";
import { AuthSession, AuthSessionState, Subject } from "../../domain";
import { toEventEnvelope } from "../support/event-envelope";

/** Request to start (complete) identity verification for a new session. */
export interface StartIdentityVerificationRequest {
  /** Caller-supplied session identifier (generated at the edge). */
  readonly sessionId: string;
  /** Authorization code returned by the Digital ID provider redirect. */
  readonly authorizationCode: string;
  /** Redirect URI registered for the OIDC client. */
  readonly redirectUri: string;
  /** PKCE code verifier (RFC 7636), when PKCE is in use. */
  readonly codeVerifier?: string;
  /** Nonce echoed back for replay protection, when supplied at auth time. */
  readonly nonce?: string;
}

/** Result of a successful identity verification. */
export interface StartIdentityVerificationResult {
  /** The session identifier (echoes the request). */
  readonly sessionId: string;
  /** The verified OIDC subject (`sub`) — carried forward to OTP dispatch. */
  readonly subject: string;
  /** The resulting flow state (always IDENTITY_VERIFIED on success). */
  readonly status: AuthSessionState;
}

/** Collaborators required by {@link StartIdentityVerification}. */
export interface StartIdentityVerificationDeps {
  readonly digitalId: DigitalIdPort;
  readonly eventBus: EventBus;
  readonly auditWriter: AuditWriter;
  readonly clock: Clock;
}

/** Use case: verify identity via Digital ID and create the AuthSession. */
export class StartIdentityVerification {
  constructor(private readonly deps: StartIdentityVerificationDeps) {}

  async execute(
    request: StartIdentityVerificationRequest,
  ): Promise<Result<StartIdentityVerificationResult, AppError>> {
    const verifyRequest: DigitalIdVerifyIdentityRequest = {
      authorizationCode: request.authorizationCode,
      redirectUri: request.redirectUri,
      ...(request.codeVerifier === undefined ? {} : { codeVerifier: request.codeVerifier }),
      ...(request.nonce === undefined ? {} : { nonce: request.nonce }),
    };

    const outcome = await this.deps.digitalId.verifyIdentity(verifyRequest);

    if (outcome.status === "unavailable") {
      return err(
        new DependencyUnavailableError("ผู้ให้บริการยืนยันตัวตนไม่พร้อมใช้งาน กรุณาลองใหม่ภายหลัง", {
          details: { retryable: outcome.retryable },
        }),
      );
    }

    if (outcome.status === "rejected") {
      return err(
        new UnauthorizedError("ยืนยันตัวตนไม่สำเร็จ", {
          details: { reason: outcome.reason },
        }),
      );
    }

    const subjectResult = Subject.create(outcome.identity.subject);
    if (subjectResult.isErr()) {
      return err(subjectResult.error);
    }
    const subject = subjectResult.value;

    const now = this.deps.clock.now();
    const session = AuthSession.start(request.sessionId, subject);
    const verified = session.verifyIdentity(now);
    if (verified.isErr()) {
      return err(verified.error);
    }

    // Publish recorded domain events, then record an audit entry.
    for (const event of session.pullDomainEvents()) {
      await this.deps.eventBus.publish(toEventEnvelope(event));
    }
    await this.deps.auditWriter.record({
      actorType: ActorType.VOTER,
      action: "IdentityVerified",
      entityRef: request.sessionId,
      metadata: { subject: subject.value },
    });

    return ok({
      sessionId: request.sessionId,
      subject: subject.value,
      status: session.state,
    });
  }
}
