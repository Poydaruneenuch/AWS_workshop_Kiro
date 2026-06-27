/**
 * voter-registration smoke (task 5.4).
 *
 * Exercises the authenticated-voter + EC-admin HTTP contract (api-spec.md, base
 * `/api/v1/voter`) plus the double-vote-prevention invariant:
 *   - check eligibility → register online (200 → 201)
 *   - registration outside the window is blocked (422 REGISTRATION_CLOSED)
 *   - ineligible voter cannot register (403 NOT_ELIGIBLE)
 *   - duplicate registration (409 ALREADY_REGISTERED)
 *   - double-vote prevention (correctness.md P-VR1): MarkVoteCast twice for the
 *     same (voter, election) → exactly one recorded cast (idempotent)
 *
 * Offline / self-contained like the election-admin + foundation E2Es: rather
 * than depend on a deployed server (the API `main.ts` bootstrap boots the full
 * DI graph, and Playwright's transpiler does not emit the decorator metadata
 * NestJS DI needs), this test stands up a tiny in-process HTTP app that wires the
 * REAL application use cases (CheckEligibility, RegisterOnlineVoting,
 * MarkVoteCast) over the unit's STUB ACL adapters (StubCivilRegistryAdapter /
 * StubCentralPollingAdapter — the production seam, D3-1) and the in-memory port
 * fakes, and reproduces the exact controller → HTTP mapping (200/201/403/409/422)
 * and the `{ data, meta }` / `{ error: { code, ... } }` envelopes. The Prisma /
 * Redis adapters are covered by the Vitest integration suites (Phase 3/4).
 *
 * If pointed at a real server (set E2E_API_BASE_URL) it targets that base URL
 * and skips gracefully when unreachable, so collection never hard-fails.
 */
import "reflect-metadata";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { type AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";

import { expect, request as playwrightRequest, test, type APIRequestContext } from "@playwright/test";

import { AppError, ErrorCode } from "../../src/core/domain/app-error";
import {
  CheckEligibility,
  MarkVoteCast,
  RegisterOnlineVoting,
} from "../../src/modules/voter-registration/application";
import {
  FakeClock,
  InMemoryEligibilityCache,
  InMemoryRegistrationRepository,
  InMemoryRegistrationWindowRepository,
  InMemoryVoteCastRepository,
  InMemoryVoterRepository,
  RecordingAuditWriter,
  RecordingEventBus,
} from "../../src/modules/voter-registration/application/__tests__/fakes";
import {
  AlreadyRegisteredError,
  NotEligibleError,
  RegistrationClosedError,
  RegistrationWindow,
  VoteChannel,
  isRecordedVoteCastState,
} from "../../src/modules/voter-registration/domain";
import {
  StubCentralPollingAdapter,
  StubCivilRegistryAdapter,
} from "../../src/modules/voter-registration/infrastructure/external";

const API_PREFIX = "/api/v1";
const NATIONAL_ID_SALT = "voter-registration-e2e-salt";

/** Deterministic Civil Registry fixtures (synthetic ids — not real people). */
const ELIGIBLE_NATIONAL_ID = "1000000000001"; // age 35, BKK-01 (default eligible)
const UNDERAGE_NATIONAL_ID = "1000000000002"; // age 16 → UNDERAGE

/** ErrorCode → HTTP status (mirrors the GlobalExceptionFilter + unit additions). */
const CODE_TO_STATUS: Record<string, number> = {
  [ErrorCode.VALIDATION]: 400,
  [ErrorCode.UNAUTHORIZED]: 401,
  [ErrorCode.FORBIDDEN]: 403,
  [ErrorCode.NOT_FOUND]: 404,
  [ErrorCode.CONFLICT]: 409,
  [ErrorCode.DEPENDENCY_UNAVAILABLE]: 503,
  [ErrorCode.INTERNAL]: 500,
  // voter-registration interface codes (api-spec.md — Error Mapping เพิ่มเติม).
  NOT_ELIGIBLE: 403,
  ALREADY_REGISTERED: 409,
  REGISTRATION_CLOSED: 422,
};

/** Shared in-memory backend so HTTP mutations are visible across requests + asserts. */
interface Backend {
  clock: FakeClock;
  voters: InMemoryVoterRepository;
  registrationWindows: InMemoryRegistrationWindowRepository;
  registrations: InMemoryRegistrationRepository;
  voteCasts: InMemoryVoteCastRepository;
  checkEligibility: CheckEligibility;
  registerOnlineVoting: RegisterOnlineVoting;
  markVoteCast: MarkVoteCast;
}

/** Build the REAL use cases over the stub ACL adapters + in-memory fakes. */
function buildBackend(): Backend {
  const clock = new FakeClock("2026-03-01T00:00:00.000Z");
  const civilRegistry = new StubCivilRegistryAdapter();
  const centralPolling = new StubCentralPollingAdapter();
  const eligibilityCache = new InMemoryEligibilityCache();
  const voters = new InMemoryVoterRepository();
  const registrationWindows = new InMemoryRegistrationWindowRepository();
  const registrations = new InMemoryRegistrationRepository();
  const voteCasts = new InMemoryVoteCastRepository();
  const eventBus = new RecordingEventBus();
  const auditWriter = new RecordingAuditWriter();

  const checkEligibility = new CheckEligibility({
    civilRegistry,
    eligibilityCache,
    voters,
    clock,
    nationalIdSalt: NATIONAL_ID_SALT,
  });

  const registerOnlineVoting = new RegisterOnlineVoting({
    checkEligibility,
    registrationWindows,
    registrations,
    eventBus,
    auditWriter,
    clock,
  });

  const markVoteCast = new MarkVoteCast({
    centralPolling,
    voters,
    voteCasts,
    eventBus,
    auditWriter,
    clock,
  });

  return {
    clock,
    voters,
    registrationWindows,
    registrations,
    voteCasts,
    checkEligibility,
    registerOnlineVoting,
    markVoteCast,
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

/**
 * Map a use-case AppError to its HTTP envelope, reproducing the controller's
 * domain → interface error translation (RegistrationClosedError → 422
 * REGISTRATION_CLOSED, NotEligibleError → 403 NOT_ELIGIBLE, AlreadyRegisteredError
 * → 409 ALREADY_REGISTERED). Other AppErrors pass through by their own code.
 */
function sendAppError(res: ServerResponse, error: AppError, requestId: string): void {
  let code: string = error.code;
  if (error instanceof RegistrationClosedError) {
    code = "REGISTRATION_CLOSED";
  } else if (error instanceof NotEligibleError) {
    code = "NOT_ELIGIBLE";
  } else if (error instanceof AlreadyRegisteredError) {
    code = "ALREADY_REGISTERED";
  }
  const status = CODE_TO_STATUS[code] ?? 500;
  sendError(res, status, code, error.message, requestId, error.details);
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
 * Tiny HTTP app mirroring the VoterRegistrationController contract using the REAL
 * use cases. The controller → HTTP mapping (api-spec.md) is reproduced exactly.
 */
function createSmokeServer(backend: Backend): Server {
  return createServer((req: IncomingMessage, res: ServerResponse) => {
    const requestId = randomUUID();
    const method = req.method ?? "GET";
    const path = (req.url ?? "/").split("?")[0];

    void (async () => {
      // --- POST /api/v1/voter/eligibility/check -----------------------------
      if (method === "POST" && path === `${API_PREFIX}/voter/eligibility/check`) {
        const body = await readJson(req);
        const result = await backend.checkEligibility.execute({
          nationalId: String(body.nationalId ?? ""),
        });
        if (result.isErr()) {
          sendAppError(res, result.error, requestId);
          return;
        }
        const decision = result.value;
        // Strip the internal voterId — never exposed over HTTP (PDPA).
        sendData(
          res,
          200,
          decision.eligible
            ? { eligible: true, districtCode: decision.districtCode }
            : { eligible: false, reasons: decision.reasons },
          requestId,
        );
        return;
      }

      // --- POST /api/v1/voter/registrations ---------------------------------
      if (method === "POST" && path === `${API_PREFIX}/voter/registrations`) {
        const body = await readJson(req);
        const result = await backend.registerOnlineVoting.execute({
          electionId: String(body.electionId ?? ""),
          nationalId: String(body.nationalId ?? ""),
        });
        if (result.isErr()) {
          sendAppError(res, result.error, requestId);
          return;
        }
        const value = result.value;
        sendData(
          res,
          201,
          {
            registrationId: value.registrationId,
            status: value.status,
            confirmationRef: value.confirmationRef,
            districtCode: value.districtCode,
          },
          requestId,
        );
        return;
      }

      sendError(res, 404, ErrorCode.NOT_FOUND, `No route for ${method} ${path}`, requestId);
    })().catch((cause) => {
      sendError(res, 500, ErrorCode.INTERNAL, `Unhandled error: ${String(cause)}`, requestId);
    });
  });
}

/** Seed an OPEN registration window for `electionId` (covers the test clock). */
function seedOpenWindow(backend: Backend, electionId: string): void {
  const window = RegistrationWindow.create(
    new Date("2026-02-01T00:00:00.000Z"),
    new Date("2026-04-01T00:00:00.000Z"),
  );
  expect(window.isOk()).toBe(true);
  backend.registrationWindows.seed(electionId, window.unwrap());
}

/** Seed a CLOSED (already-elapsed) registration window for `electionId`. */
function seedClosedWindow(backend: Backend, electionId: string): void {
  const window = RegistrationWindow.create(
    new Date("2026-01-01T00:00:00.000Z"),
    new Date("2026-02-01T00:00:00.000Z"),
  );
  expect(window.isOk()).toBe(true);
  backend.registrationWindows.seed(electionId, window.unwrap());
}

test.describe("voter-registration — smoke (eligibility → register, window, double-vote)", () => {
  let server: Server | undefined;
  let backend: Backend | undefined;
  let api: APIRequestContext;
  let usingExternal = false;

  test.beforeAll(async () => {
    const externalBaseURL = process.env.E2E_API_BASE_URL;

    if (externalBaseURL !== undefined) {
      let reachable = false;
      try {
        const probe = await playwrightRequest.newContext({ baseURL: externalBaseURL });
        const probeRes = await probe.get(`${API_PREFIX}/health`, { timeout: 2000 });
        reachable = probeRes.status() < 500;
        await probe.dispose();
      } catch {
        reachable = false;
      }
      test.skip(!reachable, `API not reachable at ${externalBaseURL}`);
      usingExternal = true;
      api = await playwrightRequest.newContext({ baseURL: externalBaseURL });
      return;
    }

    backend = buildBackend();
    server = createSmokeServer(backend);
    await new Promise<void>((resolve) => server!.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    api = await playwrightRequest.newContext({ baseURL: `http://127.0.0.1:${port}` });
  });

  test.afterAll(async () => {
    await api?.dispose();
    if (server !== undefined) {
      await new Promise<void>((resolve, reject) =>
        server!.close((err) => (err ? reject(err) : resolve())),
      );
    }
  });

  test("check eligibility returns 200 { eligible: true, districtCode } (no PII)", async () => {
    const res = await api.post(`${API_PREFIX}/voter/eligibility/check`, {
      data: { nationalId: ELIGIBLE_NATIONAL_ID },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.data.eligible).toBe(true);
    expect(typeof body.data.districtCode).toBe("string");
    // Internal voterId must never be exposed.
    expect(body.data.voterId).toBeUndefined();
    expect(typeof body.meta.requestId).toBe("string");
  });

  test("check eligibility for an underage voter returns 200 { eligible: false, reasons }", async () => {
    const res = await api.post(`${API_PREFIX}/voter/eligibility/check`, {
      data: { nationalId: UNDERAGE_NATIONAL_ID },
    });
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.data.eligible).toBe(false);
    expect(Array.isArray(body.data.reasons)).toBe(true);
    expect(body.data.reasons.length).toBeGreaterThan(0);
  });

  test("eligibility → register online within the open window returns 201 REGISTERED", async () => {
    test.skip(usingExternal, "registration window must be seeded in the in-process backend");
    const electionId = randomUUID();
    seedOpenWindow(backend!, electionId);

    // (1) eligibility check
    const eligibility = await api.post(`${API_PREFIX}/voter/eligibility/check`, {
      data: { nationalId: ELIGIBLE_NATIONAL_ID },
    });
    expect(eligibility.status()).toBe(200);
    expect((await eligibility.json()).data.eligible).toBe(true);

    // (2) register
    const register = await api.post(`${API_PREFIX}/voter/registrations`, {
      data: { electionId, nationalId: ELIGIBLE_NATIONAL_ID },
    });
    expect(register.status()).toBe(201);
    const body = await register.json();
    expect(body.data.status).toBe("REGISTERED");
    expect(typeof body.data.registrationId).toBe("string");
    expect(typeof body.data.confirmationRef).toBe("string");
    expect(typeof body.data.districtCode).toBe("string");
  });

  test("registration outside the window is blocked (422 REGISTRATION_CLOSED)", async () => {
    test.skip(usingExternal, "registration window must be seeded in the in-process backend");
    const electionId = randomUUID();
    seedClosedWindow(backend!, electionId);

    const res = await api.post(`${API_PREFIX}/voter/registrations`, {
      data: { electionId, nationalId: ELIGIBLE_NATIONAL_ID },
    });
    expect(res.status()).toBe(422);
    expect((await res.json()).error.code).toBe("REGISTRATION_CLOSED");
  });

  test("an ineligible voter cannot register (403 NOT_ELIGIBLE)", async () => {
    test.skip(usingExternal, "registration window must be seeded in the in-process backend");
    const electionId = randomUUID();
    seedOpenWindow(backend!, electionId);

    const res = await api.post(`${API_PREFIX}/voter/registrations`, {
      data: { electionId, nationalId: UNDERAGE_NATIONAL_ID },
    });
    expect(res.status()).toBe(403);
    expect((await res.json()).error.code).toBe("NOT_ELIGIBLE");
  });

  test("a duplicate registration is rejected (409 ALREADY_REGISTERED)", async () => {
    test.skip(usingExternal, "registration window must be seeded in the in-process backend");
    const electionId = randomUUID();
    seedOpenWindow(backend!, electionId);

    const first = await api.post(`${API_PREFIX}/voter/registrations`, {
      data: { electionId, nationalId: ELIGIBLE_NATIONAL_ID },
    });
    expect(first.status()).toBe(201);

    const second = await api.post(`${API_PREFIX}/voter/registrations`, {
      data: { electionId, nationalId: ELIGIBLE_NATIONAL_ID },
    });
    expect(second.status()).toBe(409);
    expect((await second.json()).error.code).toBe("ALREADY_REGISTERED");
  });

  // The double-vote invariant (P-VR1) is the source-of-truth guarantee consumed
  // by ballot-voting. MarkVoteCast has no HTTP route (it is driven by the
  // crypto.vote.submitted event handler), so it is asserted directly against the
  // in-process backend, which shares the vote-cast repository. (Skipped when
  // targeting a real server.)
  test("double-vote prevention: MarkVoteCast twice → exactly one recorded cast (P-VR1)", async () => {
    test.skip(backend === undefined, "P-VR1 is asserted against the in-process backend");
    const b = backend!;
    const electionId = randomUUID();
    const voter = b.voters.seed(randomUUID(), "BKK-01");

    // First cast — central polling acknowledges → CONFIRMED, freshly inserted.
    const first = await b.markVoteCast.execute({
      voterId: voter.voterId,
      electionId,
      channel: VoteChannel.ONLINE,
    });
    expect(first.isOk()).toBe(true);
    expect(first.unwrap().idempotent).toBe(false);

    // Second cast (retry / second channel) — idempotent, no new recorded cast.
    const second = await b.markVoteCast.execute({
      voterId: voter.voterId,
      electionId,
      channel: VoteChannel.BOOTH,
    });
    expect(second.isOk()).toBe(true);
    expect(second.unwrap().idempotent).toBe(true);

    // Exactly one cast persisted for (voter, election), and it is a recorded cast.
    const stored = await b.voteCasts.findByVoterAndElection(voter.voterId, electionId);
    expect(stored).not.toBeNull();
    expect(isRecordedVoteCastState(stored!.state)).toBe(true);
    // Both calls resolve to the same authoritative state (single recorded cast).
    expect(second.unwrap().state).toBe(first.unwrap().state);
  });
});
