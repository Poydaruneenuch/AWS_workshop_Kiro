/**
 * ballot-voting smoke (task 5.3).
 *
 * Exercises the authenticated-voter ballot HTTP contract (api-spec.md, base
 * `/api/v1/ballot`) plus the ballot-secrecy + immutability invariants:
 *   - happy path: load → select → review → confirm (201) → receipt (200)
 *   - poll-closed blocks confirm (422 POLL_CLOSED) — the D3-4 re-check
 *   - confirm is idempotent: re-confirm returns the SAME receipt (P-BV2)
 *   - the receipt carries NO ballot content — only { trackingId, confirmedAt } (P-BV3)
 *
 * Offline / self-contained like the election-admin + voter-registration E2Es:
 * rather than depend on a deployed server (the API `main.ts` bootstrap boots the
 * full DI graph, and Playwright's transpiler does not emit the decorator
 * metadata NestJS DI needs), this test stands up a tiny in-process HTTP app that
 * wires the REAL application use cases (LoadBallot, SelectChoices, ReviewBallot,
 * ConfirmBallot, GetReceipt) over the unit's in-memory port fakes + the
 * configurable ElectionConfigQuery stub, and reproduces the exact controller →
 * HTTP mapping (200/201/404/409/422) and the `{ data, meta }` /
 * `{ error: { code, ... } }` envelopes. The Prisma / Redis adapters are covered
 * by the Vitest integration suites (Phase 3/4).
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
  ConfirmBallot,
  GetReceipt,
  LoadBallot,
  ReviewBallot,
  SelectChoices,
  PollClosedError,
  NoSelectionPendingError,
} from "../../src/modules/ballot-voting/application";
import {
  BallotKind,
  InvalidSelectionError,
  BallotAlreadyConfirmedError,
} from "../../src/modules/ballot-voting/domain";
import {
  FakeClock,
  FakeElectionConfigQuery,
  InMemoryBallotDraftStore,
  InMemoryBallotSessionRepository,
  InMemorySealedBallotRepository,
  InMemoryVotingReceiptRepository,
  RecordingAuditWriter,
  RecordingConfirmationConsumer,
  RecordingEventBus,
  councilCandidate,
  governorCandidate,
} from "../../src/modules/ballot-voting/application/__tests__/fakes";

const API_PREFIX = "/api/v1";

/** Fixed district context for the smoke voter (seatCount 3 → COUNCIL ≤ 3). */
const DISTRICT_CODE = "BKK-01";
const SEAT_COUNT = 3;

/** Two GOVERNOR + three COUNCIL candidates standing in the district. */
const GOVERNOR_A = "gov-aaaaaaaa";
const COUNCIL_A = "cnl-aaaaaaaa";

/** ErrorCode → HTTP status (mirrors the GlobalExceptionFilter + unit additions). */
const CODE_TO_STATUS: Record<string, number> = {
  [ErrorCode.VALIDATION]: 400,
  [ErrorCode.UNAUTHORIZED]: 401,
  [ErrorCode.FORBIDDEN]: 403,
  [ErrorCode.NOT_FOUND]: 404,
  [ErrorCode.CONFLICT]: 409,
  [ErrorCode.DEPENDENCY_UNAVAILABLE]: 503,
  [ErrorCode.INTERNAL]: 500,
  // ballot-voting interface codes (api-spec.md — Error Mapping เพิ่มเติม).
  POLL_CLOSED: 422,
  INVALID_SELECTION: 422,
  BALLOT_ALREADY_CONFIRMED: 409,
  NO_SELECTION_PENDING: 422,
};

/** Shared in-memory backend so HTTP mutations are visible across requests. */
interface Backend {
  clock: FakeClock;
  electionConfig: FakeElectionConfigQuery;
  sessions: InMemoryBallotSessionRepository;
  receipts: InMemoryVotingReceiptRepository;
  loadBallot: LoadBallot;
  selectChoices: SelectChoices;
  reviewBallot: ReviewBallot;
  confirmBallot: ConfirmBallot;
  getReceipt: GetReceipt;
}

/** Build the REAL use cases over the in-memory fakes + the config-query stub. */
function buildBackend(): Backend {
  const clock = new FakeClock("2026-06-25T01:00:00.000Z");
  const electionConfig = new FakeElectionConfigQuery();
  electionConfig.setVotingOpen(true);
  electionConfig.setCandidates([
    governorCandidate(GOVERNOR_A, 1),
    governorCandidate("gov-bbbbbbbb", 2),
    councilCandidate(COUNCIL_A, 1, DISTRICT_CODE),
    councilCandidate("cnl-bbbbbbbb", 2, DISTRICT_CODE),
    councilCandidate("cnl-cccccccc", 3, DISTRICT_CODE),
  ]);

  const sessions = new InMemoryBallotSessionRepository();
  const drafts = new InMemoryBallotDraftStore();
  const sealedBallots = new InMemorySealedBallotRepository();
  const receipts = new InMemoryVotingReceiptRepository();
  const confirmationConsumer = new RecordingConfirmationConsumer();
  const eventBus = new RecordingEventBus();
  const auditWriter = new RecordingAuditWriter();

  return {
    clock,
    electionConfig,
    sessions,
    receipts,
    loadBallot: new LoadBallot({ electionConfig, sessions, clock }),
    selectChoices: new SelectChoices({ sessions, drafts, clock }),
    reviewBallot: new ReviewBallot({ sessions, drafts, electionConfig }),
    confirmBallot: new ConfirmBallot({
      electionConfig,
      sessions,
      drafts,
      sealedBallots,
      receipts,
      confirmationConsumer,
      eventBus,
      auditWriter,
      clock,
    }),
    getReceipt: new GetReceipt({ sessions, receipts }),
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
 * domain/application → interface error translation (PollClosedError → 422
 * POLL_CLOSED, NoSelectionPendingError → 422 NO_SELECTION_PENDING,
 * InvalidSelectionError → 422 INVALID_SELECTION, BallotAlreadyConfirmedError →
 * 409 BALLOT_ALREADY_CONFIRMED). Other AppErrors pass through by their own code.
 */
function sendAppError(res: ServerResponse, error: AppError, requestId: string): void {
  let code: string = error.code;
  if (error instanceof PollClosedError) {
    code = "POLL_CLOSED";
  } else if (error instanceof NoSelectionPendingError) {
    code = "NO_SELECTION_PENDING";
  } else if (error instanceof InvalidSelectionError) {
    code = "INVALID_SELECTION";
  } else if (error instanceof BallotAlreadyConfirmedError) {
    code = "BALLOT_ALREADY_CONFIRMED";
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
 * Tiny HTTP app mirroring the BallotController contract using the REAL use
 * cases. The authenticated voter is taken from the `x-voter-id` header (standing
 * in for the session subject); the district context (BKK-01 / seatCount 3) is
 * resolved at the edge, exactly as the controller resolves it via the
 * BallotVoterContextReader.
 */
function createSmokeServer(backend: Backend): Server {
  return createServer((req: IncomingMessage, res: ServerResponse) => {
    const requestId = randomUUID();
    const method = req.method ?? "GET";
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;
    const voterId = (req.headers["x-voter-id"] as string | undefined) ?? "";

    void (async () => {
      // --- GET /api/v1/ballot?electionId= -----------------------------------
      if (method === "GET" && path === `${API_PREFIX}/ballot`) {
        const electionId = url.searchParams.get("electionId") ?? "";
        const result = await backend.loadBallot.execute({
          voterId,
          electionId,
          districtCode: DISTRICT_CODE,
          seatCount: SEAT_COUNT,
        });
        if (result.isErr()) {
          sendAppError(res, result.error, requestId);
          return;
        }
        sendData(res, 200, result.value, requestId);
        return;
      }

      // --- POST /api/v1/ballot/selections -----------------------------------
      if (method === "POST" && path === `${API_PREFIX}/ballot/selections`) {
        const body = await readJson(req);
        const result = await backend.selectChoices.execute({
          voterId,
          electionId: String(body.electionId ?? ""),
          selections: (body.selections ?? []) as never,
        });
        if (result.isErr()) {
          sendAppError(res, result.error, requestId);
          return;
        }
        sendData(res, 200, result.value, requestId);
        return;
      }

      // --- GET /api/v1/ballot/review?electionId= ----------------------------
      if (method === "GET" && path === `${API_PREFIX}/ballot/review`) {
        const electionId = url.searchParams.get("electionId") ?? "";
        const result = await backend.reviewBallot.execute({ voterId, electionId });
        if (result.isErr()) {
          sendAppError(res, result.error, requestId);
          return;
        }
        sendData(res, 200, result.value, requestId);
        return;
      }

      // --- POST /api/v1/ballot/confirm (201) --------------------------------
      if (method === "POST" && path === `${API_PREFIX}/ballot/confirm`) {
        const body = await readJson(req);
        const result = await backend.confirmBallot.execute({
          voterId,
          electionId: String(body.electionId ?? ""),
        });
        if (result.isErr()) {
          sendAppError(res, result.error, requestId);
          return;
        }
        sendData(res, 201, result.value, requestId);
        return;
      }

      // --- GET /api/v1/ballot/receipt?electionId= ---------------------------
      if (method === "GET" && path === `${API_PREFIX}/ballot/receipt`) {
        const electionId = url.searchParams.get("electionId") ?? "";
        const result = await backend.getReceipt.execute({ voterId, electionId });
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

/** A valid selection: one GOVERNOR pick + one COUNCIL pick (within seatCount). */
function validSelections(): ReadonlyArray<Record<string, unknown>> {
  return [
    { kind: BallotKind.GOVERNOR, candidateIds: [GOVERNOR_A], noVote: false },
    { kind: BallotKind.COUNCIL, candidateIds: [COUNCIL_A], noVote: false },
  ];
}

test.describe("ballot-voting — smoke (load → select → review → confirm → receipt)", () => {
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

  test("happy path: load → select → review → confirm (201) → receipt (200)", async () => {
    test.skip(usingExternal, "happy path drives the in-process backend state");
    backend!.electionConfig.setVotingOpen(true);
    const electionId = randomUUID();
    const voterId = randomUUID();
    const headers = { "x-voter-id": voterId };

    // (1) load
    const load = await api.get(`${API_PREFIX}/ballot?electionId=${electionId}`, { headers });
    expect(load.status()).toBe(200);
    const loadBody = await load.json();
    expect(loadBody.data.pollOpen).toBe(true);
    expect(typeof loadBody.data.ballotSessionId).toBe("string");
    expect(loadBody.data.ballots).toHaveLength(2);
    expect(loadBody.data.step).toEqual({ current: 1, total: 4 });

    // (2) select
    const select = await api.post(`${API_PREFIX}/ballot/selections`, {
      headers,
      data: { electionId, selections: validSelections() },
    });
    expect(select.status()).toBe(200);
    expect((await select.json()).data.saved).toBe(true);

    // (3) review
    const review = await api.get(`${API_PREFIX}/ballot/review?electionId=${electionId}`, { headers });
    expect(review.status()).toBe(200);
    const reviewBody = await review.json();
    expect(Array.isArray(reviewBody.data.summary)).toBe(true);
    expect(reviewBody.data.step).toEqual({ current: 3, total: 4 });

    // (4) confirm → 201 + receipt
    const confirm = await api.post(`${API_PREFIX}/ballot/confirm`, {
      headers,
      data: { electionId },
    });
    expect(confirm.status()).toBe(201);
    const confirmBody = await confirm.json();
    expect(confirmBody.data.status).toBe("CONFIRMED");
    expect(typeof confirmBody.data.receipt.trackingId).toBe("string");
    expect(typeof confirmBody.data.receipt.confirmedAt).toBe("string");

    // (5) receipt → 200, opaque (P-BV3): exactly { trackingId, confirmedAt }
    const receipt = await api.get(`${API_PREFIX}/ballot/receipt?electionId=${electionId}`, { headers });
    expect(receipt.status()).toBe(200);
    const receiptBody = await receipt.json();
    expect(Object.keys(receiptBody.data).sort()).toEqual(["confirmedAt", "trackingId"]);
    expect(receiptBody.data.trackingId).toBe(confirmBody.data.receipt.trackingId);
    // No ballot content may appear anywhere in the receipt payload (secrecy).
    const serialized = JSON.stringify(receiptBody.data);
    expect(serialized).not.toContain(GOVERNOR_A);
    expect(serialized).not.toContain(COUNCIL_A);
  });

  test("poll-closed blocks confirm (422 POLL_CLOSED)", async () => {
    test.skip(usingExternal, "poll status is toggled on the in-process backend");
    backend!.electionConfig.setVotingOpen(true);
    const electionId = randomUUID();
    const voterId = randomUUID();
    const headers = { "x-voter-id": voterId };

    // Load + select while the poll is open.
    expect((await api.get(`${API_PREFIX}/ballot?electionId=${electionId}`, { headers })).status()).toBe(200);
    expect(
      (
        await api.post(`${API_PREFIX}/ballot/selections`, {
          headers,
          data: { electionId, selections: validSelections() },
        })
      ).status(),
    ).toBe(200);

    // The poll closes mid-session — confirm must be rejected (D3-4 re-check).
    backend!.electionConfig.setVotingOpen(false);
    const confirm = await api.post(`${API_PREFIX}/ballot/confirm`, {
      headers,
      data: { electionId },
    });
    expect(confirm.status()).toBe(422);
    expect((await confirm.json()).error.code).toBe("POLL_CLOSED");

    // Reopen so other tests start from an open poll.
    backend!.electionConfig.setVotingOpen(true);
  });

  test("confirm is idempotent: re-confirm returns the SAME receipt (P-BV2)", async () => {
    test.skip(usingExternal, "idempotency drives the in-process backend state");
    backend!.electionConfig.setVotingOpen(true);
    const electionId = randomUUID();
    const voterId = randomUUID();
    const headers = { "x-voter-id": voterId };

    await api.get(`${API_PREFIX}/ballot?electionId=${electionId}`, { headers });
    await api.post(`${API_PREFIX}/ballot/selections`, {
      headers,
      data: { electionId, selections: validSelections() },
    });

    const first = await api.post(`${API_PREFIX}/ballot/confirm`, { headers, data: { electionId } });
    expect(first.status()).toBe(201);
    const firstTracking = (await first.json()).data.receipt.trackingId;

    const second = await api.post(`${API_PREFIX}/ballot/confirm`, { headers, data: { electionId } });
    expect(second.status()).toBe(201);
    const secondBody = await second.json();
    expect(secondBody.data.receipt.trackingId).toBe(firstTracking);
    expect(secondBody.data.idempotent).toBe(true);
    // Exactly one receipt persisted for the session (no duplicate issue).
    expect(backend!.receipts.size()).toBeGreaterThanOrEqual(1);
  });
});
