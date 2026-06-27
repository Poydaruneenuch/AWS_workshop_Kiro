/**
 * vote-crypto smoke (task 6.2).
 *
 * Exercises the authenticated-voter vote-crypto HTTP contract (api-spec.md, base
 * `/api/v1/votes`) plus the consumer-swap that wires a confirmed ballot into the
 * encrypted-vote immutable log:
 *   - GET /votes/encryption-key (VOTER) → 200, `{ scheme, curve, publicKeyHex }`;
 *     publicKeyHex is valid hex; the SAME election yields a STABLE key (US-011).
 *   - GET /votes/encryption-key without auth → 401 (guarded).
 *   - end-to-end vote path: the ballot-voting confirm flow (load → select →
 *     confirm) now routed through the REAL VoteCryptoBallotConfirmationConsumer
 *     still returns a receipt (no regression), AND an EncryptedVote lands in the
 *     immutable log with NO identity field — and the governor ciphertext
 *     decrypts under the dev secret key, proving a real encrypted vote landed.
 *
 * Offline / self-contained like the sibling API E2Es (ballot-voting,
 * election-admin, voter-registration): rather than boot the full NestJS DI graph
 * (Playwright's transpiler does not emit the decorator metadata NestJS DI needs),
 * this test stands up a tiny in-process HTTP app that wires the REAL use cases
 * (GetElectionEncryptionKey, LoadBallot, SelectChoices, ConfirmBallot) over the
 * units' in-memory port fakes + the REAL VoteCryptoBallotConfirmationConsumer +
 * the REAL StubElectionKeyProvider + SubmitEncryptedVote, and reproduces the
 * controller → HTTP mapping (200/201/401) and the `{ data, meta }` /
 * `{ error: { code, ... } }` envelopes. The Prisma / Redis adapters are covered
 * by the Vitest integration suites.
 *
 * DEVIATION NOTE: the task suggested querying the persisted EncryptedVote via
 * Prisma. The established API-E2E convention here is offline (no live DB / no
 * Nest bootstrap — see the sibling flows), so this smoke asserts against the
 * in-memory immutable log fake the SubmitEncryptedVote use case appends to
 * (it reproduces the Prisma adapter's atomic append + idempotency contract) and
 * decrypts the landed ciphertext to prove a real encrypted vote. The Prisma
 * adapter's persistence is covered by the Phase 4 integration suite.
 *
 * If pointed at a real server (set E2E_API_BASE_URL) it targets that base URL
 * and skips the in-process-only assertions, so collection never hard-fails.
 */
import "reflect-metadata";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { type AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import { Buffer } from "node:buffer";

import { expect, request as playwrightRequest, test, type APIRequestContext } from "@playwright/test";

import {
  decrypt,
  deserializeCiphertext,
  hmacSha256,
} from "@election/crypto";

import { AppError, ErrorCode } from "../../src/core/domain/app-error";
import {
  ConfirmBallot,
  LoadBallot,
  SelectChoices,
} from "../../src/modules/ballot-voting/application";
import { BallotKind } from "../../src/modules/ballot-voting/domain";
import {
  FakeClock,
  FakeElectionConfigQuery,
  InMemoryBallotDraftStore,
  InMemoryBallotSessionRepository,
  InMemorySealedBallotRepository,
  InMemoryVotingReceiptRepository,
  RecordingAuditWriter,
  RecordingEventBus,
  councilCandidate,
  governorCandidate,
} from "../../src/modules/ballot-voting/application/__tests__/fakes";
import { GetElectionEncryptionKey, SubmitEncryptedVote } from "../../src/modules/vote-crypto/application";
import { InMemoryEncryptedVoteLog } from "../../src/modules/vote-crypto/application/__tests__/fakes";
import { StubElectionKeyProvider } from "../../src/modules/vote-crypto/infrastructure/key-provider";
import { VoteCryptoBallotConfirmationConsumer } from "../../src/modules/vote-crypto/infrastructure/ballot-handoff";

const API_PREFIX = "/api/v1";

/** Fixed district context for the smoke voter (seatCount 3 → COUNCIL ≤ 3). */
const DISTRICT_CODE = "BKK-01";
const SEAT_COUNT = 3;

/** Two GOVERNOR + three COUNCIL candidates standing in the district. */
const GOVERNOR_A = "gov-aaaaaaaa";
const COUNCIL_A = "cnl-aaaaaaaa";

/** Test-only HMAC pepper for the anonymous voteToken (mirrors the app pepper). */
const VOTE_TOKEN_PEPPER = "e2e-vote-token-pepper-0123456789";

/** ErrorCode → HTTP status (mirrors the GlobalExceptionFilter). */
const CODE_TO_STATUS: Record<string, number> = {
  [ErrorCode.VALIDATION]: 400,
  [ErrorCode.UNAUTHORIZED]: 401,
  [ErrorCode.FORBIDDEN]: 403,
  [ErrorCode.NOT_FOUND]: 404,
  [ErrorCode.CONFLICT]: 409,
  [ErrorCode.DEPENDENCY_UNAVAILABLE]: 503,
  [ErrorCode.INTERNAL]: 500,
};

/** Shared in-memory backend so HTTP mutations are visible across requests. */
interface Backend {
  pepper: Uint8Array;
  voteLog: InMemoryEncryptedVoteLog;
  electionConfig: FakeElectionConfigQuery;
  getEncryptionKey: GetElectionEncryptionKey;
  loadBallot: LoadBallot;
  selectChoices: SelectChoices;
  confirmBallot: ConfirmBallot;
}

/** Build the REAL use cases over the in-memory fakes + the dev key provider. */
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

  // vote-crypto side: real key provider + verify-and-append use case + log.
  const keyProvider = new StubElectionKeyProvider();
  const voteLog = new InMemoryEncryptedVoteLog();
  const eventBus = new RecordingEventBus();
  const auditWriter = new RecordingAuditWriter();
  const submitEncryptedVote = new SubmitEncryptedVote({
    keyProvider,
    voteLog,
    eventBus,
    auditWriter,
    clock,
  });

  // The REAL consumer that ballot-voting's confirm hand-off now invokes (D3-9).
  const pepper = new TextEncoder().encode(VOTE_TOKEN_PEPPER);
  const confirmationConsumer = new VoteCryptoBallotConfirmationConsumer({
    submitEncryptedVote,
    keyProvider,
    pepper,
  });

  // ballot-voting side: real use cases over in-memory fakes + the real consumer.
  const sessions = new InMemoryBallotSessionRepository();
  const drafts = new InMemoryBallotDraftStore();
  const sealedBallots = new InMemorySealedBallotRepository();
  const receipts = new InMemoryVotingReceiptRepository();

  return {
    pepper,
    voteLog,
    electionConfig,
    getEncryptionKey: new GetElectionEncryptionKey({ keyProvider }),
    loadBallot: new LoadBallot({ electionConfig, sessions, clock }),
    selectChoices: new SelectChoices({ sessions, drafts, clock }),
    confirmBallot: new ConfirmBallot({
      electionConfig,
      sessions,
      drafts,
      sealedBallots,
      receipts,
      confirmationConsumer,
      eventBus: new RecordingEventBus(),
      auditWriter: new RecordingAuditWriter(),
      clock,
    }),
  };
}

/** Recompute the anonymous voteToken the consumer derives from a sessionId. */
function deriveVoteToken(pepper: Uint8Array, ballotSessionId: string): string {
  return Buffer.from(hmacSha256(pepper, new TextEncoder().encode(ballotSessionId))).toString("hex");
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

/** Map a use-case AppError to its HTTP envelope by its own code (filter parity). */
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

/**
 * Tiny HTTP app mirroring the VoteCryptoController + the ballot confirm flow,
 * using the REAL use cases. The authenticated voter is taken from the
 * `x-voter-id` header (standing in for the session subject); a missing header on
 * a guarded route yields 401 (mirrors AuthGuard). The district context (BKK-01 /
 * seatCount 3) is resolved at the edge, exactly as the controller resolves it.
 */
function createSmokeServer(backend: Backend): Server {
  return createServer((req: IncomingMessage, res: ServerResponse) => {
    const requestId = randomUUID();
    const method = req.method ?? "GET";
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname;
    const voterId = (req.headers["x-voter-id"] as string | undefined) ?? "";

    void (async () => {
      // --- GET /api/v1/votes/encryption-key?electionId= (VOTER) -------------
      if (method === "GET" && path === `${API_PREFIX}/votes/encryption-key`) {
        if (voterId.length === 0) {
          sendError(res, 401, ErrorCode.UNAUTHORIZED, "ต้องเข้าสู่ระบบก่อน", requestId);
          return;
        }
        const electionId = url.searchParams.get("electionId") ?? "";
        const result = await backend.getEncryptionKey.execute({ electionId });
        if (result.isErr()) {
          sendAppError(res, result.error, requestId);
          return;
        }
        sendData(res, 200, result.value, requestId);
        return;
      }

      // --- GET /api/v1/ballot?electionId= (load) ----------------------------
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

test.describe("vote-crypto — smoke (encryption-key + encrypted-vote log via confirm)", () => {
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

  test("encryption-key (VOTER) → 200, valid hex, stable per election (US-011)", async () => {
    const electionId = randomUUID();
    const headers = { "x-voter-id": randomUUID() };

    const first = await api.get(`${API_PREFIX}/votes/encryption-key?electionId=${electionId}`, { headers });
    expect(first.status()).toBe(200);
    const body = await first.json();
    expect(body.data.scheme).toBe("exponential-elgamal");
    expect(body.data.curve).toBe("secp256k1");
    expect(typeof body.data.publicKeyHex).toBe("string");
    // Compressed secp256k1 public key: 33 bytes = 66 lowercase-hex chars.
    expect(body.data.publicKeyHex).toMatch(/^[0-9a-f]+$/);
    expect(body.data.publicKeyHex.length).toBe(66);

    // Same election ⇒ stable key (deterministic provider).
    const second = await api.get(`${API_PREFIX}/votes/encryption-key?electionId=${electionId}`, { headers });
    expect(second.status()).toBe(200);
    expect((await second.json()).data.publicKeyHex).toBe(body.data.publicKeyHex);
  });

  test("encryption-key without auth → 401 (guarded)", async () => {
    const electionId = randomUUID();
    const res = await api.get(`${API_PREFIX}/votes/encryption-key?electionId=${electionId}`);
    expect(res.status()).toBe(401);
    expect((await res.json()).error.code).toBe(ErrorCode.UNAUTHORIZED);
  });

  test("confirm flow lands an identity-free encrypted vote in the immutable log", async () => {
    test.skip(usingExternal, "asserts against the in-process immutable-log fake");
    backend!.electionConfig.setVotingOpen(true);
    const electionId = randomUUID();
    const voterId = randomUUID();
    const headers = { "x-voter-id": voterId };

    // (1) load → capture the ballotSessionId (needed to re-derive the voteToken).
    const load = await api.get(`${API_PREFIX}/ballot?electionId=${electionId}`, { headers });
    expect(load.status()).toBe(200);
    const ballotSessionId = (await load.json()).data.ballotSessionId as string;
    expect(typeof ballotSessionId).toBe("string");

    // (2) select.
    const select = await api.post(`${API_PREFIX}/ballot/selections`, {
      headers,
      data: { electionId, selections: validSelections() },
    });
    expect(select.status()).toBe(200);

    // (3) confirm → 201 + a receipt is still issued (no regression).
    const confirm = await api.post(`${API_PREFIX}/ballot/confirm`, { headers, data: { electionId } });
    expect(confirm.status()).toBe(201);
    const confirmBody = await confirm.json();
    expect(confirmBody.data.status).toBe("CONFIRMED");
    expect(typeof confirmBody.data.receipt.trackingId).toBe("string");

    // (4) An EncryptedVote now exists in the immutable log for this election.
    expect(backend!.voteLog.size()).toBe(1);
    const voteToken = deriveVoteToken(backend!.pepper, ballotSessionId);
    const vote = await backend!.voteLog.findByVoteToken(voteToken);
    expect(vote).not.toBeNull();

    const view = vote!.toView();
    expect(view.electionId).toBe(electionId);
    expect(view.districtCode).toBe(DISTRICT_CODE);

    // (5) UNLINKABILITY: the persisted view carries NO identity column — only
    //     the opaque token + routing keys + encrypted payload (P-VC1).
    const viewKeys = Object.keys(view).sort();
    expect(viewKeys).toEqual(
      ["ciphertext", "districtCode", "electionId", "proof", "submittedAt", "voteToken"].sort(),
    );
    const serialized = JSON.stringify(view);
    expect(serialized).not.toContain(voterId);
    expect(serialized).not.toContain(ballotSessionId);

    // (6) The governor ciphertext decrypts under the dev secret key to the
    //     stable encoded selection (> 0) — a REAL encrypted vote landed.
    const { sk } = StubElectionKeyProvider.deriveKeyPair(electionId);
    const governor = decrypt(sk, deserializeCiphertext(view.ciphertext.governor), 255);
    expect(governor).toBeGreaterThan(0);
  });
});
