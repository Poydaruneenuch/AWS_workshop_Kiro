/**
 * AuthFlowController HTTP-contract test (tasks 4.1 / 4.2).
 *
 * Boots the REAL controller behind the foundation {@link ResponseEnvelopeInterceptor}
 * + {@link GlobalExceptionFilter} + {@link ZodValidationPipe} via NestJS + Supertest
 * (no external IO — the application use cases run over in-memory port fakes and
 * the foundation InMemoryDigitalId). Verifies the api-spec.md endpoint contract
 * and, critically, the unit-specific error mapping wired additively into the
 * foundation filter:
 *   - identity/callback → 200 { sessionId, subject, status }
 *   - otp/send          → 200 { sessionId, otpRef, expiresAt, channel }
 *   - otp/verify (ok)   → 200 { accessToken, expiresIn, subject, role }
 *   - otp/verify (bad)  → 401 UNAUTHORIZED  (details.remainingAttempts)
 *   - otp/verify (lock) → 423 ACCOUNT_LOCKED (details.lockedUntil)
 *   - otp/verify (gone) → 410 OTP_EXPIRED
 *   - validation        → 400 VALIDATION_ERROR
 *
 * Runs under the Vitest `unit` project (interface/__tests__, in-process app).
 */
import "reflect-metadata";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type INestApplication } from "@nestjs/common";
import { APP_FILTER, APP_INTERCEPTOR } from "@nestjs/core";
import { Test } from "@nestjs/testing";
import request from "supertest";

import { CorrelationIdMiddleware } from "../../../../core/interface/http/correlation-id.middleware";
import { GlobalExceptionFilter } from "../../../../core/interface/http/global-exception.filter";
import { ResponseEnvelopeInterceptor } from "../../../../core/interface/http/response-envelope.interceptor";
import { JwtService } from "../../../../core/infrastructure/auth/jwt.service";
import { InMemoryDigitalId } from "../../../../test/mocks/external";
import { RequestOtp, StartIdentityVerification, VerifyOtp } from "../../application";
import {
  FakeClock,
  InMemoryLockoutState,
  InMemoryOtpState,
  RecordingAuditWriter,
  RecordingEventBus,
} from "../../application/__tests__/fakes";
import { NdidDigitalIdAdapter } from "../../infrastructure/ndid-digital-id.adapter";
import { SessionJwtIssuer } from "../../infrastructure/session-jwt.issuer";
import { AuthFlowController } from "../http/auth-flow.controller";
import {
  DEFAULT_IDENTITY_AUTH_OIDC_CONFIG,
  IDENTITY_AUTH_OIDC_CONFIG,
} from "../http/identity-auth-oidc.config";

const TEST_SIGNING_KEY = "controller-signing-key-0123456789abcdef";
const VALID_OTP = "123456";
const WRONG_OTP = "000000";

/** Build the controller's use cases over deterministic in-memory ports. */
function buildProviders(): {
  startIdentity: StartIdentityVerification;
  requestOtp: RequestOtp;
  verifyOtp: VerifyOtp;
} {
  const clock = new FakeClock();
  const digitalId = new NdidDigitalIdAdapter(new InMemoryDigitalId({ otpCode: VALID_OTP }));
  const otpState = new InMemoryOtpState();
  const lockoutState = new InMemoryLockoutState();
  const eventBus = new RecordingEventBus();
  const auditWriter = new RecordingAuditWriter();
  const sessionIssuer = new SessionJwtIssuer(new JwtService({ signingKey: TEST_SIGNING_KEY }));

  return {
    startIdentity: new StartIdentityVerification({ digitalId, eventBus, auditWriter, clock }),
    requestOtp: new RequestOtp({ digitalId, otpState, eventBus, auditWriter, clock }),
    verifyOtp: new VerifyOtp({
      digitalId,
      otpState,
      lockoutState,
      sessionIssuer,
      eventBus,
      auditWriter,
      clock,
    }),
  };
}

describe("AuthFlowController (HTTP contract + error mapping)", () => {
  let app: INestApplication;

  beforeEach(async () => {
    const { startIdentity, requestOtp, verifyOtp } = buildProviders();

    const moduleRef = await Test.createTestingModule({
      controllers: [AuthFlowController],
      providers: [
        { provide: StartIdentityVerification, useValue: startIdentity },
        { provide: RequestOtp, useValue: requestOtp },
        { provide: VerifyOtp, useValue: verifyOtp },
        { provide: IDENTITY_AUTH_OIDC_CONFIG, useValue: DEFAULT_IDENTITY_AUTH_OIDC_CONFIG },
        { provide: APP_INTERCEPTOR, useClass: ResponseEnvelopeInterceptor },
        { provide: APP_FILTER, useClass: GlobalExceptionFilter },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    const correlation = new CorrelationIdMiddleware();
    app.use((req: never, res: never, next: () => void) => correlation.use(req, res, next));
    app.setGlobalPrefix("api/v1");
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  /** Drive identity/callback → otp/send, returning { sessionId, subject, otpRef }. */
  async function startFlow(
    authorizationCode: string,
  ): Promise<{ sessionId: string; subject: string; otpRef: string }> {
    const callback = await request(app.getHttpServer())
      .post("/api/v1/auth/identity/callback")
      .send({ code: authorizationCode, state: "state-1" })
      .expect(200);
    const { sessionId, subject } = callback.body.data;

    const send = await request(app.getHttpServer())
      .post("/api/v1/auth/otp/send")
      .send({ sessionId, subject, channel: "sms" })
      .expect(200);
    return { sessionId, subject, otpRef: send.body.data.otpRef };
  }

  it("identity/start returns an authorization URL + state + PKCE challenge (200)", async () => {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/identity/start")
      .send({})
      .expect(200);
    expect(typeof res.body.data.authorizationUrl).toBe("string");
    expect(res.body.data.authorizationUrl).toContain("code_challenge_method=S256");
    expect(typeof res.body.data.state).toBe("string");
    expect(typeof res.body.data.codeChallenge).toBe("string");
  });

  it("identity/callback verifies identity and returns the session (200)", async () => {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/identity/callback")
      .send({ code: "valid-alice", state: "state-1" })
      .expect(200);
    expect(res.body.data).toMatchObject({ subject: "sub-alice", status: "IDENTITY_VERIFIED" });
    expect(typeof res.body.data.sessionId).toBe("string");
  });

  it("identity/callback rejects an invalid code (401 UNAUTHORIZED)", async () => {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/identity/callback")
      .send({ code: "nope", state: "state-1" })
      .expect(401);
    expect(res.body.error.code).toBe("UNAUTHORIZED");
  });

  it("otp/send dispatches an OTP for a verified subject (200)", async () => {
    const callback = await request(app.getHttpServer())
      .post("/api/v1/auth/identity/callback")
      .send({ code: "valid-alice", state: "s" })
      .expect(200);
    const { sessionId, subject } = callback.body.data;

    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/otp/send")
      .send({ sessionId, subject })
      .expect(200);
    expect(typeof res.body.data.otpRef).toBe("string");
    expect(res.body.data.channel).toBe("sms");
    expect(typeof res.body.data.expiresAt).toBe("string");
  });

  it("otp/verify with the correct code issues a session JWT (200)", async () => {
    const { sessionId, otpRef } = await startFlow("valid-alice");

    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/otp/verify")
      .send({ sessionId, otpRef, code: VALID_OTP })
      .expect(200);

    expect(res.body.data).toMatchObject({ subject: "sub-alice", role: "VOTER" });
    expect(typeof res.body.data.accessToken).toBe("string");
    expect(typeof res.body.data.expiresIn).toBe("number");
  });

  it("otp/verify with a wrong code returns 401 with details.remainingAttempts", async () => {
    const { sessionId, otpRef } = await startFlow("valid-carol");

    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/otp/verify")
      .send({ sessionId, otpRef, code: WRONG_OTP })
      .expect(401);

    expect(res.body.error.code).toBe("UNAUTHORIZED");
    expect(res.body.error.details.remainingAttempts).toBeGreaterThanOrEqual(0);
  });

  it("otp/verify maps a locked account to 423 ACCOUNT_LOCKED (details.lockedUntil)", async () => {
    const { sessionId, otpRef } = await startFlow("valid-bob");

    let lockedRes: request.Response | undefined;
    for (let i = 0; i < 5; i += 1) {
      const res = await request(app.getHttpServer())
        .post("/api/v1/auth/otp/verify")
        .send({ sessionId, otpRef, code: WRONG_OTP });
      if (res.status === 423) {
        lockedRes = res;
        break;
      }
      expect(res.status).toBe(401);
    }

    expect(lockedRes).toBeDefined();
    expect(lockedRes?.body.error.code).toBe("ACCOUNT_LOCKED");
    expect(typeof lockedRes?.body.error.details.lockedUntil).toBe("string");
  });

  it("otp/verify maps an unknown/expired OTP ref to 410 OTP_EXPIRED", async () => {
    const { sessionId } = await startFlow("valid-dave");

    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/otp/verify")
      .send({ sessionId, otpRef: "otp-does-not-exist", code: VALID_OTP })
      .expect(410);

    expect(res.body.error.code).toBe("OTP_EXPIRED");
  });

  it("rejects a malformed request body with 400 VALIDATION_ERROR", async () => {
    const res = await request(app.getHttpServer())
      .post("/api/v1/auth/otp/verify")
      .send({ sessionId: "s" })
      .expect(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
  });
});
