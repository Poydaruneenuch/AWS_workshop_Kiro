/**
 * election-admin lifecycle smoke (task 5.4).
 *
 * Exercises the EC-admin HTTP contract (api-spec.md, base `/api/v1/admin`,
 * RBAC EC_ADMIN) plus the provided cross-unit poll-window contract:
 *   - configure election → add candidate → set schedule → open → close (200/201)
 *   - emergency EXTEND on an OPEN poll → 200 (close instant moves forward)
 *   - poll-window enforcement via ElectionConfigQueryPort.getPollStatus:
 *     voting is open only while OPEN and `now ∈ [openAt, closeAt]`; blocked
 *     before openAt and after closeAt.
 *
 * Offline / self-contained like the identity-auth + foundation E2Es: rather than
 * depend on a deployed server (the API `main.ts` bootstrap is still a Phase-1
 * placeholder, and Playwright's transpiler does not emit the decorator metadata
 * NestJS DI needs), this test stands up a tiny in-process HTTP app that wires the
 * REAL application use cases (CreateElectionEvent, ConfigurePollSchedule,
 * OpenPoll, ClosePoll, TriggerEmergencyControl) + the REAL ElectionConfigQuery
 * over in-memory port fakes (repository / scheduler / metrics), and reproduces
 * the exact controller → HTTP mapping (201/200/400/404/409) and the
 * `{ data, meta }` / `{ error: { code, ... } }` envelopes. The Prisma / Redis
 * adapters are covered by the Vitest integration suites (tasks 3.3 / 4.3).
 *
 * If pointed at a real server (set E2E_API_BASE_URL) it targets that base URL
 * and skips gracefully when unreachable, so collection never hard-fails.
 */
import "reflect-metadata";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { type AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";

import { expect, request as playwrightRequest, test, type APIRequestContext } from "@playwright/test";

import { AppError, ErrorCode, NotFoundError } from "../../src/core/domain/app-error";
import {
  ClosePoll,
  ConfigurePollSchedule,
  CreateElectionEvent,
  ElectionConfigQuery,
  OpenPoll,
  TriggerEmergencyControl,
} from "../../src/modules/election-admin/application";
import {
  FakeClock,
  InMemoryElectionRepository,
  RecordingAuditWriter,
  RecordingEventBus,
  RecordingPollScheduler,
} from "../../src/modules/election-admin/application/__tests__/fakes";
import {
  BallotType,
  Candidate,
  CandidateRef,
} from "../../src/modules/election-admin/domain";

const API_PREFIX = "/api/v1";

/** ErrorCode → HTTP status (mirrors the foundation GlobalExceptionFilter). */
const CODE_TO_STATUS: Record<string, number> = {
  [ErrorCode.VALIDATION]: 400,
  [ErrorCode.UNAUTHORIZED]: 401,
  [ErrorCode.FORBIDDEN]: 403,
  [ErrorCode.NOT_FOUND]: 404,
  [ErrorCode.CONFLICT]: 409,
  [ErrorCode.DEPENDENCY_UNAVAILABLE]: 503,
  [ErrorCode.INTERNAL]: 500,
};

/** Shared in-memory backend so HTTP mutations are visible to the config query. */
interface Backend {
  repository: InMemoryElectionRepository;
  configQuery: ElectionConfigQuery;
  createElection: CreateElectionEvent;
  configureSchedule: ConfigurePollSchedule;
  openPoll: OpenPoll;
  closePoll: ClosePoll;
  emergency: TriggerEmergencyControl;
}

/** Build the REAL use cases + ElectionConfigQuery over deterministic fakes. */
function buildBackend(): Backend {
  const repository = new InMemoryElectionRepository();
  const scheduler = new RecordingPollScheduler();
  const eventBus = new RecordingEventBus();
  const auditWriter = new RecordingAuditWriter();
  const clock = new FakeClock();

  return {
    repository,
    configQuery: new ElectionConfigQuery(repository),
    createElection: new CreateElectionEvent({ repository, auditWriter, clock }),
    configureSchedule: new ConfigurePollSchedule({ repository, scheduler, auditWriter, clock }),
    openPoll: new OpenPoll({ repository, eventBus, auditWriter, clock }),
    closePoll: new ClosePoll({ repository, eventBus, auditWriter, clock }),
    emergency: new TriggerEmergencyControl({ repository, scheduler, eventBus, auditWriter, clock }),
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

/** Map an AppError to its error envelope + status (GlobalExceptionFilter parity). */
function sendAppError(res: ServerResponse, error: AppError, requestId: string): void {
  const status = CODE_TO_STATUS[error.code] ?? 500;
  sendError(res, status, error.code, error.message, requestId, error.details);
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

/** `/admin/elections/{id}/{action}` path matcher → { id, action }. */
function matchElectionPath(path: string): { id: string; action: string } | null {
  const prefix = `${API_PREFIX}/admin/elections/`;
  if (!path.startsWith(prefix)) {
    return null;
  }
  const rest = path.slice(prefix.length);
  const slash = rest.indexOf("/");
  if (slash < 0) {
    return null;
  }
  return { id: rest.slice(0, slash), action: rest.slice(slash + 1) };
}

/**
 * Tiny HTTP app mirroring the ElectionAdminController contract using the REAL
 * use cases. The controller → HTTP mapping (api-spec.md) is reproduced exactly,
 * including the candidate-registration orchestration over the repository.
 */
function createSmokeServer(backend: Backend): Server {
  return createServer((req: IncomingMessage, res: ServerResponse) => {
    const requestId = randomUUID();
    const method = req.method ?? "GET";
    const path = (req.url ?? "/").split("?")[0];

    void (async () => {
      // --- POST /api/v1/admin/elections -------------------------------------
      if (method === "POST" && path === `${API_PREFIX}/admin/elections`) {
        const body = await readJson(req);
        const result = await backend.createElection.execute({ name: String(body.name ?? "") });
        if (result.isErr()) {
          sendAppError(res, result.error, requestId);
          return;
        }
        sendData(res, 201, result.value, requestId);
        return;
      }

      const matched = matchElectionPath(path);

      // --- POST /api/v1/admin/elections/:id/candidates ----------------------
      if (method === "POST" && matched?.action === "candidates") {
        const body = await readJson(req);
        const election = await backend.repository.loadElection(matched.id);
        if (election === null) {
          sendAppError(res, new NotFoundError("ไม่พบการเลือกตั้งที่ระบุ"), requestId);
          return;
        }
        const refResult = CandidateRef.create({
          ballotType: body.ballotType === "GOVERNOR" ? BallotType.GOVERNOR : BallotType.COUNCIL,
          districtCode: (body.districtCode as string | undefined) ?? null,
          number: Number(body.number),
        });
        if (refResult.isErr()) {
          sendAppError(res, refResult.error, requestId);
          return;
        }
        const candidateId = randomUUID();
        const candidateResult = Candidate.create(candidateId, refResult.value, {
          name: String(body.name ?? ""),
          party: (body.party as string | undefined) ?? null,
          photoUrl: (body.photoUrl as string | undefined) ?? null,
        });
        if (candidateResult.isErr()) {
          sendAppError(res, candidateResult.error, requestId);
          return;
        }
        const added = election.addCandidate(candidateResult.value);
        if (added.isErr()) {
          sendAppError(res, added.error, requestId);
          return;
        }
        await backend.repository.saveElection(election);
        sendData(
          res,
          201,
          {
            candidateId,
            electionId: matched.id,
            ballotType: candidateResult.value.ballotType,
            districtCode: candidateResult.value.districtCode,
            number: candidateResult.value.number,
          },
          requestId,
        );
        return;
      }

      // --- PUT /api/v1/admin/elections/:id/schedule -------------------------
      if (method === "PUT" && matched?.action === "schedule") {
        const body = await readJson(req);
        const result = await backend.configureSchedule.execute({
          electionId: matched.id,
          openAt: new Date(String(body.openAt)),
          closeAt: new Date(String(body.closeAt)),
        });
        if (result.isErr()) {
          sendAppError(res, result.error, requestId);
          return;
        }
        sendData(res, 200, result.value, requestId);
        return;
      }

      // --- POST /api/v1/admin/elections/:id/open ----------------------------
      if (method === "POST" && matched?.action === "open") {
        const result = await backend.openPoll.execute({ electionId: matched.id });
        if (result.isErr()) {
          sendAppError(res, result.error, requestId);
          return;
        }
        sendData(res, 200, result.value, requestId);
        return;
      }

      // --- POST /api/v1/admin/elections/:id/close ---------------------------
      if (method === "POST" && matched?.action === "close") {
        const result = await backend.closePoll.execute({ electionId: matched.id });
        if (result.isErr()) {
          sendAppError(res, result.error, requestId);
          return;
        }
        sendData(res, 200, result.value, requestId);
        return;
      }

      // --- POST /api/v1/admin/elections/:id/emergency -----------------------
      if (method === "POST" && matched?.action === "emergency") {
        const body = await readJson(req);
        const result = await backend.emergency.execute({
          electionId: matched.id,
          action: body.action as "PAUSE" | "RESUME" | "EXTEND",
          ...(body.newCloseAt === undefined ? {} : { newCloseAt: new Date(String(body.newCloseAt)) }),
        });
        if (result.isErr()) {
          sendAppError(res, result.error, requestId);
          return;
        }
        sendData(res, 200, result.value, requestId);
        return;
      }

      sendError(res, 404, ErrorCode.NOT_FOUND, `No route for ${method} ${path}`, requestId);
    })().catch((cause) => {
      sendError(res, 500, ErrorCode.INTERNAL, `Unhandled error: ${String(cause)}`, requestId);
    });
  });
}

const OPEN_AT = "2026-05-10T08:00:00.000Z";
const CLOSE_AT = "2026-05-10T17:00:00.000Z";
const EXTENDED_CLOSE_AT = "2026-05-10T19:00:00.000Z";

/** Create an election and register one GOVERNOR candidate; return its id. */
async function createConfiguredElection(api: APIRequestContext): Promise<string> {
  const created = await api.post(`${API_PREFIX}/admin/elections`, {
    data: { name: "เลือกตั้งผู้ว่าฯ กทม. (E2E)" },
  });
  expect(created.status()).toBe(201);
  const electionId = (await created.json()).data.electionId as string;

  const candidate = await api.post(`${API_PREFIX}/admin/elections/${electionId}/candidates`, {
    data: { ballotType: "GOVERNOR", number: 1, name: "ผู้สมัคร ก" },
  });
  expect(candidate.status()).toBe(201);
  return electionId;
}

test.describe("election-admin lifecycle — smoke (configure → open → close, emergency, poll window)", () => {
  let server: Server | undefined;
  let backend: Backend | undefined;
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

  test("full lifecycle: create → candidate → schedule → open → close (200/201)", async () => {
    const electionId = await createConfiguredElection(api);

    const schedule = await api.put(`${API_PREFIX}/admin/elections/${electionId}/schedule`, {
      data: { openAt: OPEN_AT, closeAt: CLOSE_AT },
    });
    expect(schedule.status()).toBe(200);
    const scheduleBody = await schedule.json();
    expect(scheduleBody.data.state).toBe("SCHEDULED");
    expect(typeof scheduleBody.data.scheduleId).toBe("string");

    const open = await api.post(`${API_PREFIX}/admin/elections/${electionId}/open`);
    expect(open.status()).toBe(200);
    expect((await open.json()).data.state).toBe("OPEN");

    const close = await api.post(`${API_PREFIX}/admin/elections/${electionId}/close`);
    expect(close.status()).toBe(200);
    expect((await close.json()).data.state).toBe("CLOSED");
  });

  test("setting a schedule with openAt ≥ closeAt is rejected (400 VALIDATION_ERROR)", async () => {
    const electionId = await createConfiguredElection(api);
    const res = await api.put(`${API_PREFIX}/admin/elections/${electionId}/schedule`, {
      data: { openAt: CLOSE_AT, closeAt: OPEN_AT },
    });
    expect(res.status()).toBe(400);
    expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
  });

  test("scheduling an unknown election returns 404 NOT_FOUND", async () => {
    const res = await api.put(`${API_PREFIX}/admin/elections/${randomUUID()}/schedule`, {
      data: { openAt: OPEN_AT, closeAt: CLOSE_AT },
    });
    expect(res.status()).toBe(404);
    expect((await res.json()).error.code).toBe("NOT_FOUND");
  });

  test("duplicate candidate number in the same scope returns 409 CONFLICT", async () => {
    const electionId = await createConfiguredElection(api);
    // The helper already registered GOVERNOR #1 — registering #1 again collides.
    const res = await api.post(`${API_PREFIX}/admin/elections/${electionId}/candidates`, {
      data: { ballotType: "GOVERNOR", number: 1, name: "ผู้สมัคร ข" },
    });
    expect(res.status()).toBe(409);
    expect((await res.json()).error.code).toBe("CONFLICT");
  });

  test("emergency EXTEND on an OPEN poll returns 200 and moves closeAt forward", async () => {
    const electionId = await createConfiguredElection(api);
    await api.put(`${API_PREFIX}/admin/elections/${electionId}/schedule`, {
      data: { openAt: OPEN_AT, closeAt: CLOSE_AT },
    });
    await api.post(`${API_PREFIX}/admin/elections/${electionId}/open`);

    const extend = await api.post(`${API_PREFIX}/admin/elections/${electionId}/emergency`, {
      data: { action: "EXTEND", newCloseAt: EXTENDED_CLOSE_AT },
    });
    expect(extend.status()).toBe(200);
    const body = await extend.json();
    expect(body.data.action).toBe("EXTEND");
    expect(body.data.state).toBe("OPEN");
    expect(new Date(body.data.closeAt).getTime()).toBe(new Date(EXTENDED_CLOSE_AT).getTime());
  });

  test("emergency EXTEND backwards is rejected (400 VALIDATION_ERROR — monotonic)", async () => {
    const electionId = await createConfiguredElection(api);
    await api.put(`${API_PREFIX}/admin/elections/${electionId}/schedule`, {
      data: { openAt: OPEN_AT, closeAt: CLOSE_AT },
    });
    await api.post(`${API_PREFIX}/admin/elections/${electionId}/open`);

    const res = await api.post(`${API_PREFIX}/admin/elections/${electionId}/emergency`, {
      data: { action: "EXTEND", newCloseAt: OPEN_AT },
    });
    expect(res.status()).toBe(400);
    expect((await res.json()).error.code).toBe("VALIDATION_ERROR");
  });

  // The poll-window enforcement is the cross-unit contract consumed by
  // ballot-voting / counting-results. It is validated directly against the
  // provided ElectionConfigQueryPort over the same in-memory backend, since the
  // smoke server shares that repository. (Skipped when targeting a real server.)
  test("poll-window: voting is open only inside [openAt, closeAt] while OPEN", async () => {
    test.skip(backend === undefined, "poll-window contract is asserted against the in-process backend");
    const b = backend!;

    const created = await b.createElection.execute({ name: "เลือกตั้ง (poll window)" });
    expect(created.isOk()).toBe(true);
    const electionId = created.unwrap().electionId;

    const openAt = new Date(OPEN_AT);
    const closeAt = new Date(CLOSE_AT);
    const configured = await b.configureSchedule.execute({ electionId, openAt, closeAt });
    expect(configured.isOk()).toBe(true);

    // SCHEDULED (not yet open) → never open, even inside the window.
    const insideTime = new Date(openAt.getTime() + 60 * 60 * 1000);
    let status = await b.configQuery.getPollStatus(electionId, insideTime);
    expect(status.state).toBe("SCHEDULED");
    expect(status.isVotingOpen).toBe(false);

    // Open the poll.
    const opened = await b.openPoll.execute({ electionId });
    expect(opened.isOk()).toBe(true);

    // OPEN + inside the window → voting open.
    status = await b.configQuery.getPollStatus(electionId, insideTime);
    expect(status.state).toBe("OPEN");
    expect(status.isVotingOpen).toBe(true);

    // OPEN + before openAt → blocked.
    const beforeOpen = new Date(openAt.getTime() - 60 * 1000);
    expect((await b.configQuery.getPollStatus(electionId, beforeOpen)).isVotingOpen).toBe(false);

    // OPEN + after closeAt → blocked.
    const afterClose = new Date(closeAt.getTime() + 60 * 1000);
    expect((await b.configQuery.getPollStatus(electionId, afterClose)).isVotingOpen).toBe(false);

    // After CLOSE → blocked regardless of instant.
    const closed = await b.closePoll.execute({ electionId });
    expect(closed.isOk()).toBe(true);
    const afterCloseStatus = await b.configQuery.getPollStatus(electionId, insideTime);
    expect(afterCloseStatus.state).toBe("CLOSED");
    expect(afterCloseStatus.isVotingOpen).toBe(false);
  });
});
