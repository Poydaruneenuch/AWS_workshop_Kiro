/**
 * identity-auth login-flow smoke (task 5.2).
 *
 * Exercises the public HTTP contract of the pre-vote authentication flow
 * (api-spec.md, base `/api/v1/auth`):
 *   - POST identity/callback → otp/send → otp/verify → 200 { accessToken, ... }
 *   - lockout path: repeated wrong OTPs → 423 ACCOUNT_LOCKED (details.lockedUntil)
 *
 * Offline / self-contained like the foundation E2E (foundation-api.e2e.ts):
 * rather than depend on a deployed server (the API `main.ts` bootstrap is still
 * a Phase-1 placeholder, and Playwright's transpiler does not emit the decorator
 * metadata NestJS DI needs), this test stands up a tiny in-process HTTP app that
 * wires the REAL application use cases (StartIdentityVerification, RequestOtp,
 * VerifyOtp) over in-memory port fakes + the foundation InMemoryDigitalId, and
 * reproduces the exact controller → HTTP mapping (200 / 401 / 410 / 423) and the
 * `{ data, meta }` / `{ error: { code, ... } }` envelopes. The Redis-backed
 * adapters are covered by the Vitest integration suite (task 5.1).
 *
 * If pointed at a real server (set E2E_API_BASE_URL) it targets that base URL
 * and skips gracefully when unreachable, so collection never hard-fails.
 */
import "reflect-metadata";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { type AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";

import { expect, request as playwrightRequest, test, type APIRequestContext } from "@playwright/test";

import { Role } from "../../src/core/domain/role";
import { JwtService } from "../../src/core/infrastructure/auth/jwt.service";
import {
  RequestOtp,
  StartIdentityVerification,
  VerifyOtp,
} from "../../src/modules/identity-auth/application";
import {
  FakeClock,
  InMemoryLockoutState,
  InMemoryOtpState,
  RecordingAuditWriter,
  RecordingEventBus,
} from "../../src/modules/identity-auth/application/__tests__/fakes";
import { NdidDigitalIdAdapter } from "../../src/modules/identity-auth/infrastructure/ndid-digital-id.adapter";
import { SessionJwtIssuer } from "../../src/modules/identity-auth/infrastructure/session-jwt.issuer";
import { InMemoryDigitalId } from "../../src/test/mocks/external/digital-id.mock";

const API_PREFIX = "/api/v1";
const REDIRECT_URI = "https://app.local/auth/callback";
const TEST_SIGNING_KEY = "e2e-identity-signing-key-0123456789abcdef";
const VALID_OTP = "123456";
const WRONG_OTP = "000000";

/** Build the real use cases over deterministic in-memory ports + mock provider. */
function buildUseCases(): {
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

/** Wrap a success body in the `{ data, meta }` response envelope. */
function sendData(res: ServerResponse, status: number, data: unknown, requestId: string): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify({ data, meta: { requestId } }));
}

/** Emit the `{ error: { code, message, details?, requestId } }` error envelope. */
function sendError(
  res: ServerResponse,
  status: number,
  code: string,
  message: string,
  requestId: string,
  details?: unknown,
): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(
    JSON.stringify({
      error: { code, message, requestId, ...(details === undefined ? {} : { details }) },
    }),
  );
}

/** Read and JSON-parse a request body (empty body → {}). */
async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(chunk as Buffer);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  return raw.length === 0 ? {} : (JSON.parse(raw) as Record<string, unknown>);
}

/**
 * Tiny HTTP app mirroring the AuthFlowController contract using the REAL use
 * cases. The controller → HTTP mapping (api-spec.md) is reproduced exactly.
 */
function createSmokeServer(): Server {
  const { startIdentity, requestOtp, verifyOtp } = buildUseCases();

  return createServer((req: IncomingMessage, res: ServerResponse) => {
    const requestId = randomUUID();
    const method = req.method ?? "GET";
    const path = (req.url ?? "/").split("?")[0];

    void (async () => {
      // --- POST /api/v1/auth/identity/callback ------------------------------
      if (method === "POST" && path === `${API_PREFIX}/auth/identity/callback`) {
        const body = await readJson(req);
        const result = await startIdentity.execute({
          sessionId: randomUUID(),
          authorizationCode: String(body.code ?? ""),
          redirectUri: REDIRECT_URI,
        });
        if (result.isErr()) {
          sendError(res, 401, result.error.code, result.error.message, requestId, result.error.details);
          return;
        }
        const { sessionId, subject, status } = result.value;
        sendData(res, 200, { sessionId, subject, status }, requestId);
        return;
      }

      // --- POST /api/v1/auth/otp/send ---------------------------------------
      if (method === "POST" && path === `${API_PREFIX}/auth/otp/send`) {
        const body = await readJson(req);
        const result = await requestOtp.execute({
          sessionId: String(body.sessionId ?? ""),
          subject: String(body.subject ?? ""),
        });
        if (result.isErr()) {
          sendError(res, 409, result.error.code, result.error.message, requestId, result.error.details);
          return;
        }
        const { sessionId, otpRef, expiresAt, channel } = result.value;
        sendData(res, 200, { sessionId, otpRef, expiresAt, channel }, requestId);
        return;
      }

      // --- POST /api/v1/auth/otp/verify -------------------------------------
      if (method === "POST" && path === `${API_PREFIX}/auth/otp/verify`) {
        const body = await readJson(req);
        const result = await verifyOtp.execute({
          sessionId: String(body.sessionId ?? ""),
          otpRef: String(body.otpRef ?? ""),
          code: String(body.code ?? ""),
        });
        if (result.isErr()) {
          sendError(res, 503, result.error.code, result.error.message, requestId, result.error.details);
          return;
        }
        const outcome = result.value;
        switch (outcome.status) {
          case "authenticated":
            sendData(
              res,
              200,
              {
                accessToken: outcome.accessToken,
                expiresIn: outcome.expiresIn,
                subject: outcome.subject,
                role: outcome.role,
              },
              requestId,
            );
            return;
          case "invalid":
            sendError(res, 401, "UNAUTHORIZED", "รหัส OTP ไม่ถูกต้อง", requestId, {
              remainingAttempts: outcome.remainingAttempts,
            });
            return;
          case "locked":
            sendError(res, 423, "ACCOUNT_LOCKED", "บัญชีถูกล็อกชั่วคราว", requestId, {
              lockedUntil: outcome.lockedUntil,
            });
            return;
          case "expired":
            sendError(res, 410, "OTP_EXPIRED", "รหัส OTP หมดอายุหรือถูกใช้ไปแล้ว", requestId);
            return;
        }
      }

      sendError(res, 404, "NOT_FOUND", `No route for ${method} ${path}`, requestId);
    })().catch((cause) => {
      sendError(res, 500, "INTERNAL_ERROR", `Unhandled error: ${String(cause)}`, requestId);
    });
  });
}

/** Run identity/callback → otp/send, returning { sessionId, otpRef }. */
async function startFlow(
  api: APIRequestContext,
  authorizationCode: string,
): Promise<{ sessionId: string; otpRef: string }> {
  const callback = await api.post(`${API_PREFIX}/auth/identity/callback`, {
    data: { code: authorizationCode, state: "state-xyz" },
  });
  expect(callback.status()).toBe(200);
  const callbackBody = await callback.json();
  const { sessionId, subject } = callbackBody.data;

  const send = await api.post(`${API_PREFIX}/auth/otp/send`, {
    data: { sessionId, subject, channel: "sms" },
  });
  expect(send.status()).toBe(200);
  const sendBody = await send.json();
  return { sessionId, otpRef: sendBody.data.otpRef };
}

test.describe("identity-auth login flow — smoke (callback → otp → JWT, lockout)", () => {
  let server: Server;
  let api: APIRequestContext;

  test.beforeAll(async () => {
    const externalBaseURL = process.env.E2E_API_BASE_URL;

    if (externalBaseURL !== undefined) {
      let reachable = false;
      try {
        const probe = await playwrightRequest.newContext({ baseURL: externalBaseURL });
        const res = await probe.get(`${API_PREFIX}/health`, { timeout: 2000 });
        reachable = res.status() < 500;
        await probe.dispose();
      } catch {
        reachable = false;
      }
      test.skip(!reachable, `API not reachable at ${externalBaseURL}`);
      api = await playwrightRequest.newContext({ baseURL: externalBaseURL });
      return;
    }

    server = createSmokeServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    api = await playwrightRequest.newContext({ baseURL: `http://127.0.0.1:${port}` });
  });

  test.afterAll(async () => {
    await api?.dispose();
    if (server !== undefined) {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });

  test("identity/callback returns a verified subject + session id", async () => {
    const res = await api.post(`${API_PREFIX}/auth/identity/callback`, {
      data: { code: "valid-alice", state: "state-1" },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.data.subject).toBe("sub-alice");
    expect(body.data.status).toBe("IDENTITY_VERIFIED");
    expect(typeof body.data.sessionId).toBe("string");
  });

  test("full happy path: callback → otp/send → otp/verify → 200 { accessToken }", async () => {
    const { sessionId, otpRef } = await startFlow(api, "valid-alice");

    const verify = await api.post(`${API_PREFIX}/auth/otp/verify`, {
      data: { sessionId, otpRef, code: VALID_OTP },
    });
    expect(verify.status()).toBe(200);

    const body = await verify.json();
    expect(typeof body.data.accessToken).toBe("string");
    expect(body.data.accessToken.length).toBeGreaterThan(0);
    expect(body.data.subject).toBe("sub-alice");
    expect(body.data.role).toBe(Role.VOTER);
    expect(typeof body.data.expiresIn).toBe("number");

    // The minted token is a real, verifiable internal session JWT.
    const verifier = new JwtService({ signingKey: TEST_SIGNING_KEY });
    const session = await verifier.verify(body.data.accessToken);
    expect(session).toEqual({ sub: "sub-alice", role: "VOTER" });
  });

  test("wrong OTP returns 401 UNAUTHORIZED with details.remainingAttempts", async () => {
    const { sessionId, otpRef } = await startFlow(api, "valid-carol");

    const res = await api.post(`${API_PREFIX}/auth/otp/verify`, {
      data: { sessionId, otpRef, code: WRONG_OTP },
    });
    expect(res.status()).toBe(401);
    const body = await res.json();
    expect(body.error.code).toBe("UNAUTHORIZED");
    expect(body.error.details.remainingAttempts).toBeGreaterThanOrEqual(0);
  });

  test("lockout path: repeated wrong OTPs eventually return 423 ACCOUNT_LOCKED", async () => {
    const { sessionId, otpRef } = await startFlow(api, "valid-bob");

    let lockedBody: { error: { code: string; details?: { lockedUntil?: string } } } | undefined;
    for (let i = 0; i < 5; i += 1) {
      const res = await api.post(`${API_PREFIX}/auth/otp/verify`, {
        data: { sessionId, otpRef, code: WRONG_OTP },
      });
      if (res.status() === 423) {
        lockedBody = await res.json();
        break;
      }
      expect(res.status()).toBe(401);
    }

    expect(lockedBody).toBeDefined();
    expect(lockedBody?.error.code).toBe("ACCOUNT_LOCKED");
    expect(typeof lockedBody?.error.details?.lockedUntil).toBe("string");
  });
});
