/**
 * counting-results smoke (task 6.2).
 *
 * Exercises the counting-results HTTP contract (api-spec.md, base
 * `/api/v1/counting`) end-to-end over the REAL application use cases:
 *   - generate a threshold key (ceremony/seed) + a poll-closed READY TallySession;
 *   - k trustees POST /key-shares (EC_ADMIN) → SubmitDecryptionKeyShare (verify
 *     DLEQ + idempotent collect);
 *   - POST /tally (EC_ADMIN) → TallyVotes (homomorphic aggregate +
 *     threshold-decrypt) → per-position governor + per-district council +
 *     turnout / no-vote matching the known two-district ground truth;
 *   - POST /publish (EC_ADMIN) → PublishResults;
 *   - GET /results (public) → the published, identity-free projection;
 *   - GET /verify?trackingId= (public) → recorded + included + counted, with NO
 *     ballot content (US-015.3);
 *   - decrypt-before-close is rejected → 422 POLL_OPEN (US-013.1, fail-closed);
 *   - a guarded route without auth → 401.
 *
 * Offline / self-contained like the sibling API E2Es (vote-crypto, ballot-voting,
 * election-admin): rather than boot the full NestJS DI graph (Playwright's
 * transpiler does not emit the decorator metadata NestJS DI needs), this test
 * stands up a tiny in-process HTTP app that wires the REAL use cases over the
 * unit's in-memory port fakes + the REAL `@election/crypto` threshold primitives,
 * and reproduces the controller → HTTP mapping (200/401/404/422) and the
 * `{ data, meta }` / `{ error: { code, ... } }` envelopes (incl. the unit-specific
 * POLL_OPEN / THRESHOLD_NOT_MET / KEY_UNAVAILABLE codes). The Prisma / Redis
 * adapters + the full DI composition are covered by the Vitest suites and the
 * Phase-6 boot check.
 *
 * If pointed at a real server (set E2E_API_BASE_URL) it targets that base URL and
 * skips the in-process-only assertions, so collection never hard-fails.
 */
import "reflect-metadata";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { type AddressInfo } from "node:net";

import { expect, request as playwrightRequest, test, type APIRequestContext } from "@playwright/test";

import { AppError, ErrorCode, NotFoundError } from "../../src/core/domain";
import {
  ClosedPollRequiredError,
  GetResults,
  InvalidDleqProofError,
  PublishResults,
  ResultsNotPublishedError,
  SubmitDecryptionKeyShare,
  TallyVotes,
  ThresholdKeyUnavailableError,
  ThresholdNotMetError,
  VerifyVoteInclusion,
} from "../../src/modules/counting-results/application";
import {
  buildColumns,
  buildRecords,
  buildSubmitPartials,
  buildThresholdKey,
  FakeClock,
  FakeElectionConfigQuery,
  FakeElectionKeyLifecycle,
  FakeEncryptedVoteReader,
  FakeVoteInclusionProof,
  InMemoryKeyShareRepository,
  InMemoryTallyResultRepository,
  RecordingAuditWriter,
  RecordingEventBus,
  readySession,
} from "../../src/modules/counting-results/application/__tests__/fakes";
import {
  BALLOTS,
  CANDIDATES_BY_DISTRICT,
  DISTRICT_1,
  DISTRICT_2,
  RACE_CONFIG,
} from "../../src/modules/counting-results/application/__tests__/scenario";

const API_PREFIX = "/api/v1";
const ELECTION_ID = "election-1";
const MERKLE_ROOT = "merkle-root-hex";
const K = 2;
const N = 3;

/** ErrorCode → HTTP status (mirrors the GlobalExceptionFilter foundation map). */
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
  config: FakeElectionConfigQuery;
  submitKeyShare: SubmitDecryptionKeyShare;
  tallyVotes: TallyVotes;
  publishResults: PublishResults;
  getResults: GetResults;
  verifyVoteInclusion: VerifyVoteInclusion;
  partialsByTrustee: { trusteeId: string; partials: ReturnType<typeof buildSubmitPartials> }[];
}

/** Build the REAL counting use cases over the in-memory fakes + real crypto. */
function buildBackend(pollClosed: boolean): Backend {
  const key = buildThresholdKey(K, N, ELECTION_ID);
  const records = buildRecords(key.pk, BALLOTS);
  const columns = buildColumns(records, RACE_CONFIG);

  const results = new InMemoryTallyResultRepository();
  results.setSession(readySession(K, N, ELECTION_ID)); // poll closed → READY session.

  const keyShares = new InMemoryKeyShareRepository();
  const voteReader = new FakeEncryptedVoteReader(records, MERKLE_ROOT);
  const config = new FakeElectionConfigQuery(
    pollClosed ? { isVotingOpen: false, isClosed: true } : { isVotingOpen: true, isClosed: false },
    CANDIDATES_BY_DISTRICT,
  );
  const keyLifecycle = new FakeElectionKeyLifecycle(key.view);
  const clock = new FakeClock();
  const inclusion = new FakeVoteInclusionProof({
    root: MERKLE_ROOT,
    proof: { index: 0, siblings: [] },
    leafHash: "0a0b0c",
  });

  // The k trustee submissions a real ceremony would POST (canonical column order).
  const partialsByTrustee = Array.from({ length: K }, (_, i) => ({
    trusteeId: `trustee-${i + 1}`,
    partials: buildSubmitPartials(key.shares[i]!, columns),
  }));

  return {
    config,
    submitKeyShare: new SubmitDecryptionKeyShare({
      results,
      keyShares,
      keyLifecycle,
      auditWriter: new RecordingAuditWriter(),
      clock,
    }),
    tallyVotes: new TallyVotes({
      results,
      keyShares,
      voteReader,
      configQuery: config,
      keyLifecycle,
      eventBus: new RecordingEventBus(),
      auditWriter: new RecordingAuditWriter(),
      clock,
    }),
    publishResults: new PublishResults({
      results,
      eventBus: new RecordingEventBus(),
      auditWriter: new RecordingAuditWriter(),
      clock,
    }),
    getResults: new GetResults({ results }),
    verifyVoteInclusion: new VerifyVoteInclusion({ inclusion, results }),
    partialsByTrustee,
  };
}

/** Wrap a success body in the `{ data, meta }` response envelope. */
function sendData(res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify({ data, meta: { requestId: "e2e" } }));
}

/** Emit the `{ error: { code, message, details? } }` error envelope. */
function sendError(res: ServerResponse, status: number, code: string, message: string, details?: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: { code, message, requestId: "e2e", ...(details === undefined ? {} : { details }) } }));
}

/**
 * Maps a counting AppError to the api-spec HTTP outcome (mirrors the controller's
 * {@link toCountingHttpError}): the documented unit-specific status + code for
 * the known errors, else the foundation code → status map.
 */
function sendCountingError(res: ServerResponse, error: AppError): void {
  if (error instanceof ClosedPollRequiredError) {
    sendError(res, 422, "POLL_OPEN", error.message, error.details);
    return;
  }
  if (error instanceof ThresholdNotMetError) {
    sendError(res, 422, "THRESHOLD_NOT_MET", error.message, error.details);
    return;
  }
  if (error instanceof InvalidDleqProofError) {
    sendError(res, 422, "INVALID_DLEQ_PROOF", error.message, error.details);
    return;
  }
  if (error instanceof ThresholdKeyUnavailableError) {
    sendError(res, 503, "KEY_UNAVAILABLE", error.message, error.details);
    return;
  }
  if (error instanceof ResultsNotPublishedError || error instanceof NotFoundError) {
    sendError(res, 404, "NOT_FOUND", error.message, error.details);
    return;
  }
  sendError(res, CODE_TO_STATUS[error.code] ?? 500, error.code, error.message, error.details);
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
 * Tiny HTTP app mirroring the CountingResultsController. The EC_ADMIN session is
 * taken from the `x-ec-admin-id` header (standing in for the auth principal); a
 * missing header on a guarded route yields 401 (mirrors AuthGuard). The
 * `results` / `verify` reads are public (no auth).
 */
function createSmokeServer(backend: Backend): Server {
  return createServer((req: IncomingMessage, res: ServerResponse) => {
    const method = req.method ?? "GET";
    const url = new URL(req.url ?? "/", "http://localhost");
    const segments = url.pathname.split("/").filter((s) => s.length > 0); // [api, v1, counting, :id, :action]
    const isCounting = segments[0] === "api" && segments[1] === "v1" && segments[2] === "counting";
    const electionId = segments[3] ?? "";
    const action = segments[4] ?? "";
    const admin = (req.headers["x-ec-admin-id"] as string | undefined) ?? "";

    void (async () => {
      if (!isCounting || electionId.length === 0) {
        sendError(res, 404, ErrorCode.NOT_FOUND, `No route for ${method} ${url.pathname}`);
        return;
      }

      // --- POST /:id/key-shares (EC_ADMIN) ----------------------------------
      if (method === "POST" && action === "key-shares") {
        if (admin.length === 0) {
          sendError(res, 401, ErrorCode.UNAUTHORIZED, "ต้องเข้าสู่ระบบก่อน");
          return;
        }
        const body = await readJson(req);
        const result = await backend.submitKeyShare.execute({
          electionId,
          trusteeId: String(body.trusteeId ?? ""),
          partials: (body.partials ?? []) as never,
        });
        if (result.isErr()) {
          sendCountingError(res, result.error);
          return;
        }
        sendData(res, 200, result.value);
        return;
      }

      // --- POST /:id/tally (EC_ADMIN) ---------------------------------------
      if (method === "POST" && action === "tally") {
        if (admin.length === 0) {
          sendError(res, 401, ErrorCode.UNAUTHORIZED, "ต้องเข้าสู่ระบบก่อน");
          return;
        }
        const result = await backend.tallyVotes.execute({ electionId });
        if (result.isErr()) {
          sendCountingError(res, result.error);
          return;
        }
        sendData(res, 200, result.value);
        return;
      }

      // --- POST /:id/publish (EC_ADMIN) -------------------------------------
      if (method === "POST" && action === "publish") {
        if (admin.length === 0) {
          sendError(res, 401, ErrorCode.UNAUTHORIZED, "ต้องเข้าสู่ระบบก่อน");
          return;
        }
        const result = await backend.publishResults.execute({ electionId });
        if (result.isErr()) {
          sendCountingError(res, result.error);
          return;
        }
        sendData(res, 200, result.value);
        return;
      }

      // --- GET /:id/results (public) ----------------------------------------
      if (method === "GET" && action === "results") {
        const result = await backend.getResults.execute({ electionId });
        if (result.isErr()) {
          sendCountingError(res, result.error);
          return;
        }
        sendData(res, 200, result.value);
        return;
      }

      // --- GET /:id/verify?trackingId= (public) -----------------------------
      if (method === "GET" && action === "verify") {
        const result = await backend.verifyVoteInclusion.execute({
          electionId,
          trackingId: url.searchParams.get("trackingId") ?? "",
        });
        if (result.isErr()) {
          sendCountingError(res, result.error);
          return;
        }
        sendData(res, 200, result.value);
        return;
      }

      sendError(res, 404, ErrorCode.NOT_FOUND, `No route for ${method} ${url.pathname}`);
    })().catch((cause) => {
      sendError(res, 500, ErrorCode.INTERNAL, `Unhandled error: ${String(cause)}`);
    });
  });
}

/** Starts a fresh in-process smoke server + an APIRequestContext bound to it. */
async function startInProcess(pollClosed: boolean): Promise<{
  api: APIRequestContext;
  backend: Backend;
  close: () => Promise<void>;
}> {
  const backend = buildBackend(pollClosed);
  const server = createSmokeServer(backend);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const api = await playwrightRequest.newContext({ baseURL: `http://127.0.0.1:${port}` });
  return {
    api,
    backend,
    close: async () => {
      await api.dispose();
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    },
  };
}

const ADMIN = { "x-ec-admin-id": "ec-admin-1" };

test.describe("counting-results — smoke (key-shares → tally → publish → results → verify)", () => {
  let usingExternal = false;
  let externalApi: APIRequestContext | undefined;

  test.beforeAll(async () => {
    const externalBaseURL = process.env.E2E_API_BASE_URL;
    if (externalBaseURL === undefined) {
      return;
    }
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
    externalApi = await playwrightRequest.newContext({ baseURL: externalBaseURL });
  });

  test.afterAll(async () => {
    await externalApi?.dispose();
  });

  test("decrypt-before-close is rejected → 422 POLL_OPEN (US-013.1)", async () => {
    test.skip(usingExternal, "asserts against the in-process counting backend");
    const { api, close } = await startInProcess(false); // poll still OPEN
    try {
      const res = await api.post(`${API_PREFIX}/counting/${ELECTION_ID}/tally`, { headers: ADMIN });
      expect(res.status()).toBe(422);
      expect((await res.json()).error.code).toBe("POLL_OPEN");
    } finally {
      await close();
    }
  });

  test("a guarded route (POST tally) without auth → 401", async () => {
    test.skip(usingExternal, "asserts against the in-process counting backend");
    const { api, close } = await startInProcess(true);
    try {
      const res = await api.post(`${API_PREFIX}/counting/${ELECTION_ID}/tally`);
      expect(res.status()).toBe(401);
      expect((await res.json()).error.code).toBe(ErrorCode.UNAUTHORIZED);
    } finally {
      await close();
    }
  });

  test("full flow: k key-shares → tally → publish → results + verify", async () => {
    test.skip(usingExternal, "asserts against the in-process counting backend");
    const { api, backend, close } = await startInProcess(true); // poll CLOSED
    try {
      // Results not published yet → 404 NOT_FOUND (fail-closed public read).
      const early = await api.get(`${API_PREFIX}/counting/${ELECTION_ID}/results`);
      expect(early.status()).toBe(404);
      expect((await early.json()).error.code).toBe("NOT_FOUND");

      // (1) k trustees submit verifiable partial decryptions.
      for (let i = 0; i < backend.partialsByTrustee.length; i += 1) {
        const t = backend.partialsByTrustee[i]!;
        const res = await api.post(`${API_PREFIX}/counting/${ELECTION_ID}/key-shares`, {
          headers: ADMIN,
          data: { trusteeId: t.trusteeId, partials: t.partials },
        });
        expect(res.status()).toBe(200);
        const body = await res.json();
        expect(body.data.received).toBe(true);
        expect(body.data.threshold).toBe(K);
        expect(body.data.collected).toBe(i + 1);
      }

      // (2) tally → threshold-decrypt + per-candidate totals (known ground truth).
      const tally = await api.post(`${API_PREFIX}/counting/${ELECTION_ID}/tally`, { headers: ADMIN });
      expect(tally.status()).toBe(200);
      const tallied = (await tally.json()).data;
      expect(tallied.state).toBe("DECRYPTED");
      expect(tallied.districtsTallied).toBe(2);
      // Governor: G1 = 2, G2 = 1, no-vote = 1, turnout = 4.
      const gov = new Map<string, number>(
        (tallied.governor.candidates as { candidateId: string; count: number }[]).map((c) => [
          c.candidateId,
          c.count,
        ]),
      );
      expect(gov.get("G1")).toBe(2);
      expect(gov.get("G2")).toBe(1);
      expect(tallied.governor.noVote).toBe(1);
      expect(tallied.governor.turnout).toBe(4);

      // (3) publish.
      const publish = await api.post(`${API_PREFIX}/counting/${ELECTION_ID}/publish`, { headers: ADMIN });
      expect(publish.status()).toBe(200);
      const published = (await publish.json()).data;
      expect(published.state).toBe("PUBLISHED");
      expect(typeof published.publishedAt).toBe("string");

      // (4) public results → governor + per-district council + turnout / no-vote.
      const results = await api.get(`${API_PREFIX}/counting/${ELECTION_ID}/results`);
      expect(results.status()).toBe(200);
      const view = (await results.json()).data;
      expect(view.governor.turnout).toBe(4);
      const byDistrict = new Map<string, { noVote: number; candidates: { candidateId: string; count: number }[] }>(
        (view.districts as { districtCode: string; noVote: number; candidates: { candidateId: string; count: number }[] }[]).map(
          (d) => [d.districtCode, d],
        ),
      );
      const d1 = byDistrict.get(DISTRICT_1)!;
      const d1Counts = new Map(d1.candidates.map((c) => [c.candidateId, c.count]));
      expect(d1Counts.get("C11")).toBe(1);
      expect(d1Counts.get("C12")).toBe(1);
      expect(d1.noVote).toBe(0);
      const d2 = byDistrict.get(DISTRICT_2)!;
      const d2Counts = new Map(d2.candidates.map((c) => [c.candidateId, c.count]));
      expect(d2Counts.get("C21")).toBe(1);
      expect(d2Counts.get("C22")).toBe(0);
      expect(d2.noVote).toBe(1);
      expect(view.verification.merkleRoot).toBe(MERKLE_ROOT);

      // (5) individual verifiability → recorded + included + counted, NO content.
      const verify = await api.get(`${API_PREFIX}/counting/${ELECTION_ID}/verify?trackingId=vt-a`);
      expect(verify.status()).toBe(200);
      const proof = (await verify.json()).data;
      expect(proof.recorded).toBe(true);
      expect(proof.included).toBe(true);
      expect(proof.counted).toBe(true); // results are PUBLISHED.
      expect(proof.inclusionProof.root).toBe(MERKLE_ROOT);
      // US-015.3: the proof carries hashes only — no ballot content / candidate ids.
      const serialized = JSON.stringify(proof);
      expect(serialized).not.toContain("G1");
      expect(serialized).not.toContain("C11");
      expect(serialized).not.toContain("ciphertext");
    } finally {
      await close();
    }
  });
});
