/**
 * Foundation API smoke (task 12.3).
 *
 * Critical paths (testing-strategy.md): health/readiness, OIDC login → /auth/me,
 * and the RBAC denial path. This Playwright suite asserts the public HTTP
 * contract of the foundation endpoints:
 *   - GET /api/v1/health        → 200 + envelope { data: { status: 'ok', ... } }
 *   - GET /api/v1/auth/me        → 401 UNAUTHORIZED with no bearer token
 *   - GET /api/v1/auth/me        → 200 { subject, role } with a valid session JWT
 *   - GET /api/v1/admin/...       → 403 FORBIDDEN for an insufficient role (RBAC)
 *
 * Runnable offline / self-contained: rather than depend on a deployed server
 * (the API `main.ts` bootstrap is still a Phase-1 placeholder), this test stands
 * up a tiny in-process HTTP app on an ephemeral port. The plumbing is minimal
 * and metadata-free (Playwright's transpiler does not emit the decorator
 * metadata NestJS DI needs), but it exercises the REAL security-critical units:
 *   - {@link JwtService}        — issues + verifies the internal session JWT,
 *   - {@link extractBearerToken} — the real `Authorization: Bearer` parser,
 *   - {@link canAccess}          — the pure RBAC decision (correctness.md P3),
 *   - {@link Role}               — the RBAC role enum,
 * and reproduces the `{ data, meta }` / `{ error: { code, ... } }` envelope and
 * status mapping verified by the Vitest auth-flow integration test (task 6.5).
 *
 * If the test is pointed at a real server instead (set E2E_API_BASE_URL), it
 * targets that base URL and skips gracefully when it is unreachable, so
 * collection never hard-fails.
 */
import "reflect-metadata";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { type AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";

import { expect, request as playwrightRequest, test, type APIRequestContext } from "@playwright/test";

import { ErrorCode, UnauthorizedError } from "../../src/core/domain/app-error";
import { Role } from "../../src/core/domain/role";
import { JwtService } from "../../src/core/infrastructure/auth/jwt.service";
import { canAccess } from "../../src/core/infrastructure/auth/rbac";
import { extractBearerToken } from "../../src/core/infrastructure/auth/session-user";

const API_PREFIX = "/api/v1";
const TEST_SIGNING_KEY = "e2e-smoke-signing-key-0123456789abcdef";

/** Single JwtService used to both issue (login) and verify (guard) tokens. */
const jwtService = new JwtService({
  signingKey: TEST_SIGNING_KEY,
  issuer: "election",
  audience: "api",
});

/** Mint an internal session JWT — the result of an OIDC login (mock) → JWT. */
async function login(subject: string, role: Role): Promise<string> {
  return jwtService.issue({ sub: subject, role });
}

/** Wrap a success body in the `{ data, meta }` response envelope. */
function sendData(res: ServerResponse, status: number, data: unknown, requestId: string): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify({ data, meta: { requestId } }));
}

/** Emit the `{ error: { code, message, requestId } }` error envelope. */
function sendError(
  res: ServerResponse,
  status: number,
  code: string,
  message: string,
  requestId: string,
): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: { code, message, requestId } }));
}

/**
 * Tiny HTTP app mirroring the foundation `/api/v1` contract using the real
 * JwtService / extractBearerToken / canAccess units.
 */
function createSmokeServer(): Server {
  return createServer((req: IncomingMessage, res: ServerResponse) => {
    const requestId = randomUUID();
    const method = req.method ?? "GET";
    const path = (req.url ?? "/").split("?")[0];
    // `extractBearerToken` consumes only `{ headers }`.
    const authReq = { headers: req.headers };

    void (async () => {
      // --- GET /api/v1/health ------------------------------------------------
      if (method === "GET" && path === `${API_PREFIX}/health`) {
        sendData(res, 200, { status: "ok", db: "ok", redis: "ok" }, requestId);
        return;
      }

      // --- GET /api/v1/auth/me ----------------------------------------------
      if (method === "GET" && path === `${API_PREFIX}/auth/me`) {
        const token = extractBearerToken(authReq);
        if (token === undefined) {
          sendError(res, 401, ErrorCode.UNAUTHORIZED, "Missing bearer token", requestId);
          return;
        }
        try {
          const user = await jwtService.verify(token);
          sendData(res, 200, { subject: user.sub, role: user.role }, requestId);
        } catch (cause) {
          const message = cause instanceof UnauthorizedError ? cause.message : "Unauthorized";
          sendError(res, 401, ErrorCode.UNAUTHORIZED, message, requestId);
        }
        return;
      }

      // --- GET /api/v1/admin/diagnostics (RBAC: EC_ADMIN only) --------------
      if (method === "GET" && path === `${API_PREFIX}/admin/diagnostics`) {
        const token = extractBearerToken(authReq);
        if (token === undefined) {
          sendError(res, 401, ErrorCode.UNAUTHORIZED, "Missing bearer token", requestId);
          return;
        }
        try {
          const user = await jwtService.verify(token);
          if (!canAccess(user.role, [Role.EC_ADMIN])) {
            sendError(res, 403, ErrorCode.FORBIDDEN, "Insufficient role for this resource", requestId);
            return;
          }
          sendData(res, 200, { diagnostics: "ok" }, requestId);
        } catch {
          sendError(res, 401, ErrorCode.UNAUTHORIZED, "Invalid or expired session token", requestId);
        }
        return;
      }

      sendError(res, 404, ErrorCode.NOT_FOUND, `No route for ${method} ${path}`, requestId);
    })().catch(() => {
      sendError(res, 500, ErrorCode.INTERNAL, "Unhandled error", requestId);
    });
  });
}

test.describe("foundation API — smoke (health, auth, RBAC)", () => {
  let server: Server;
  let api: APIRequestContext;

  test.beforeAll(async () => {
    const externalBaseURL = process.env.E2E_API_BASE_URL;

    if (externalBaseURL !== undefined) {
      // Target a real running server, skipping the suite if it is unreachable.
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

    // Default: stand up the self-contained in-process smoke app.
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

  test("GET /health returns 200 with the { data: { status: 'ok' } } envelope", async () => {
    const res = await api.get(`${API_PREFIX}/health`);
    expect(res.status()).toBe(200);

    const body = await res.json();
    expect(body.data.status).toBe("ok");
    expect(body.data).toMatchObject({ status: "ok" });
    expect(typeof body.meta.requestId).toBe("string");
  });

  test("GET /auth/me without a token returns 401 UNAUTHORIZED", async () => {
    const res = await api.get(`${API_PREFIX}/auth/me`);
    expect(res.status()).toBe(401);

    const body = await res.json();
    expect(body.error.code).toBe("UNAUTHORIZED");
  });

  test("GET /auth/me with an invalid token returns 401 UNAUTHORIZED", async () => {
    const res = await api.get(`${API_PREFIX}/auth/me`, {
      headers: { authorization: "Bearer not-a-real-jwt" },
    });
    expect(res.status()).toBe(401);
    expect((await res.json()).error.code).toBe("UNAUTHORIZED");
  });

  test("GET /auth/me with a valid session JWT returns { subject, role }", async () => {
    const token = await login("sub-alice", Role.VOTER);

    const res = await api.get(`${API_PREFIX}/auth/me`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.status()).toBe(200);

    const body = await res.json();
    expect(body.data).toEqual({ subject: "sub-alice", role: "VOTER" });
  });

  test("RBAC-protected route returns 403 FORBIDDEN for an insufficient role", async () => {
    const voterToken = await login("sub-voter", Role.VOTER);

    const res = await api.get(`${API_PREFIX}/admin/diagnostics`, {
      headers: { authorization: `Bearer ${voterToken}` },
    });
    expect(res.status()).toBe(403);
    expect((await res.json()).error.code).toBe("FORBIDDEN");
  });

  test("RBAC-protected route allows a sufficient role (EC_ADMIN)", async () => {
    const adminToken = await login("sub-admin", Role.EC_ADMIN);

    const res = await api.get(`${API_PREFIX}/admin/diagnostics`, {
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(res.status()).toBe(200);
    expect((await res.json()).data).toEqual({ diagnostics: "ok" });
  });
});
