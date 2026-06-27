/**
 * Integration test (task 3.3) — ballot-voting Prisma repositories on PostgreSQL
 * via Testcontainers.
 *
 * Spins up a throwaway PostgreSQL, applies the Prisma migrations (foundation +
 * election-admin + voter-registration + ballot-voting), then proves the
 * persistence-level guarantees the unit relies on:
 *   1. the `unique(voterId, electionId)` constraint prevents a duplicate session
 *      (a raw second insert is rejected by the database — P2002, D3-8 / P-BV2),
 *   2. `insertIfAbsent` is idempotent under repeat AND concurrent attempts
 *      (many racing attempts collapse to exactly one row),
 *   3. `save` persists a DRAFT → CONFIRMED transition and it round-trips
 *      (status, confirmedAt, and the opaque receiptRef once a receipt exists),
 *   4. a VotingReceipt round-trips and `unique(trackingId)` is enforced (P-BV3
 *      keeps the persisted receipt content-free),
 *   5. the transient SealedBallot save → find → delete lifecycle (D3-5).
 *
 * Belongs to the integration tier (matched by the workspace glob
 * `**​/infrastructure/**​/__tests__/**​/*.spec.ts`). Requires Docker plus an
 * installed + generated Prisma client; when those prerequisites are absent the
 * suite skips each test instead of failing, so it is safe to collect anywhere.
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { PrismaService } from "../../../../../core/infrastructure/persistence";
import type { SealedBallot } from "../../../application/ports";
import { BallotKind, BallotSession, BallotSessionStatus, VotingReceipt } from "../../../domain";
import type { PrismaBallotSessionRepository } from "../prisma-ballot-session.repository";
import type { PrismaSealedBallotRepository } from "../prisma-sealed-ballot.repository";
import type { PrismaVotingReceiptRepository } from "../prisma-voting-receipt.repository";

const here = dirname(fileURLToPath(import.meta.url));
// __tests__ -> persistence -> infrastructure -> ballot-voting -> modules -> src -> api -> apps -> root
const repoRoot = resolve(here, "../../../../../../../../");

type StartedContainer = { getConnectionUri(): string; stop(): Promise<unknown> };

describe("ballot-voting Prisma repositories (integration)", () => {
  let container: StartedContainer | undefined;
  let prisma: PrismaService | undefined;
  let sessions: PrismaBallotSessionRepository | undefined;
  let receipts: PrismaVotingReceiptRepository | undefined;
  let sealedBallots: PrismaSealedBallotRepository | undefined;
  let skipReason: string | null = null;

  beforeAll(async () => {
    try {
      const { PostgreSqlContainer } = await import("@testcontainers/postgresql");
      container = await new PostgreSqlContainer("postgres:16-alpine").start();

      // Point Prisma (CLI + client) at the ephemeral container.
      process.env.DATABASE_URL = container.getConnectionUri();

      // Apply migrations: foundation + election-admin + voter-registration + ballot-voting.
      execFileSync("pnpm", ["prisma", "migrate", "deploy"], {
        cwd: repoRoot,
        stdio: "inherit",
        env: process.env,
      });

      const persistence = await import("../../../../../core/infrastructure/persistence");
      prisma = new persistence.PrismaService();
      await prisma.$connect();

      const { PrismaBallotSessionRepository } = await import("../prisma-ballot-session.repository");
      const { PrismaVotingReceiptRepository } = await import("../prisma-voting-receipt.repository");
      const { PrismaSealedBallotRepository } = await import("../prisma-sealed-ballot.repository");
      sessions = new PrismaBallotSessionRepository(prisma);
      receipts = new PrismaVotingReceiptRepository(prisma);
      sealedBallots = new PrismaSealedBallotRepository(prisma);
    } catch (error) {
      skipReason = `integration prerequisites unavailable (Docker / generated Prisma client): ${
        (error as Error).message
      }`;
    }
  }, 120_000);

  afterAll(async () => {
    if (prisma) {
      await prisma.$disconnect();
    }
    if (container) {
      await container.stop();
    }
  });

  /** Seeds a District and returns its `BKK-NN` code. */
  async function seedDistrict(seatCount = 1): Promise<string> {
    const code = `BKK-${String(Math.floor(Math.random() * 90) + 10)}`;
    await prisma!.district.upsert({
      where: { code },
      create: { code, name: "เขตทดสอบ", seatCount },
      update: { seatCount },
    });
    return code;
  }

  /** Seeds a shared-kernel Voter directly and returns its id. */
  async function seedVoter(districtCode: string): Promise<string> {
    const voter = await prisma!.voter.create({
      data: { id: randomUUID(), nationalIdHash: `hash-${randomUUID()}`, districtCode },
    });
    return voter.id;
  }

  /** Builds a fresh DRAFT ballot session for `(voterId, electionId)`. */
  function buildDraftSession(
    voterId: string,
    electionId: string,
    districtCode: string,
    seatCount = 1,
  ): BallotSession {
    return BallotSession.draft({
      id: randomUUID(),
      voterId,
      electionId,
      districtCode,
      seatCount,
      createdAt: new Date(),
    });
  }

  it("prevents a duplicate session via the unique(voterId, electionId) constraint", async (ctx) => {
    if (skipReason || !prisma || !sessions) {
      return ctx.skip();
    }
    const districtCode = await seedDistrict();
    const voterId = await seedVoter(districtCode);
    const electionId = randomUUID();

    // First session inserts.
    const first = await sessions.insertIfAbsent(buildDraftSession(voterId, electionId, districtCode));
    expect(first.inserted).toBe(true);

    // A *raw* second insert for the same (voter, election) must be rejected by
    // the database (P2002) — the constraint, not application code, is the guard.
    await expect(
      prisma.ballotSession.create({
        data: {
          id: randomUUID(),
          voterId,
          electionId,
          districtCode,
          status: BallotSessionStatus.DRAFT,
          createdAt: new Date(),
        },
      }),
    ).rejects.toMatchObject({ code: "P2002" });

    // Exactly one row persists for the pair.
    const count = await prisma.ballotSession.count({ where: { voterId, electionId } });
    expect(count).toBe(1);
  });

  it("insertIfAbsent is idempotent on repeat attempts (one row, same id)", async (ctx) => {
    if (skipReason || !prisma || !sessions) {
      return ctx.skip();
    }
    const districtCode = await seedDistrict();
    const voterId = await seedVoter(districtCode);
    const electionId = randomUUID();

    const first = await sessions.insertIfAbsent(buildDraftSession(voterId, electionId, districtCode));
    expect(first.inserted).toBe(true);

    // Repeat with a *different* aggregate (different id) for the same pair: must
    // be ignored and return the existing row.
    const repeat = await sessions.insertIfAbsent(
      buildDraftSession(voterId, electionId, districtCode),
    );
    expect(repeat.inserted).toBe(false);
    expect(repeat.current.id).toBe(first.current.id);

    expect(await prisma.ballotSession.count({ where: { voterId, electionId } })).toBe(1);
  });

  it("insertIfAbsent collapses concurrent attempts to exactly one row", async (ctx) => {
    if (skipReason || !prisma || !sessions) {
      return ctx.skip();
    }
    const districtCode = await seedDistrict();
    const voterId = await seedVoter(districtCode);
    const electionId = randomUUID();

    // Fire many racing attempts (distinct ids) at the same pair simultaneously.
    const attempts = Array.from({ length: 12 }, () =>
      buildDraftSession(voterId, electionId, districtCode),
    );
    const results = await Promise.all(attempts.map((session) => sessions!.insertIfAbsent(session)));

    // Exactly one attempt wins the insert; all others are ignored.
    const inserted = results.filter((r) => r.inserted);
    expect(inserted).toHaveLength(1);

    // Every result reports the same authoritative row, and only one row exists.
    const winnerId = inserted[0]!.current.id;
    for (const r of results) {
      expect(r.current.id).toBe(winnerId);
    }
    expect(await prisma.ballotSession.count({ where: { voterId, electionId } })).toBe(1);
  });

  it("save persists a DRAFT -> CONFIRMED transition and round-trips", async (ctx) => {
    if (skipReason || !sessions || !receipts) {
      return ctx.skip();
    }
    const districtCode = await seedDistrict();
    const voterId = await seedVoter(districtCode);
    const electionId = randomUUID();

    const draft = buildDraftSession(voterId, electionId, districtCode);
    const insert = await sessions.insertIfAbsent(draft);
    expect(insert.inserted).toBe(true);
    expect(insert.current.status).toBe(BallotSessionStatus.DRAFT);

    // Confirm the (empty/abstain-valid) ballot and persist the transition.
    const trackingId = draft.confirm(new Date()).unwrap();
    await sessions.save(draft);
    // Persist the receipt so the session's receiptRef round-trips via the join.
    await receipts.save(VotingReceipt.issue(draft, trackingId, draft.confirmedAt!));

    const reloaded = await sessions.findByVoterAndElection(voterId, electionId);
    expect(reloaded?.status).toBe(BallotSessionStatus.CONFIRMED);
    expect(reloaded?.confirmedAt).not.toBeNull();
    expect(reloaded?.receiptRef?.value).toBe(trackingId.value);
  });

  it("round-trips a receipt and enforces unique(trackingId)", async (ctx) => {
    if (skipReason || !prisma || !sessions || !receipts) {
      return ctx.skip();
    }
    const districtCode = await seedDistrict();
    const voterId = await seedVoter(districtCode);
    const electionId = randomUUID();

    const draft = buildDraftSession(voterId, electionId, districtCode);
    await sessions.insertIfAbsent(draft);
    const trackingId = draft.confirm(new Date()).unwrap();
    await sessions.save(draft);
    await receipts.save(VotingReceipt.issue(draft, trackingId, draft.confirmedAt!));

    // findByBallotSession returns an opaque, content-free receipt (P-BV3).
    const loaded = await receipts.findByBallotSession(draft.id);
    expect(loaded?.ballotSessionId).toBe(draft.id);
    expect(loaded?.trackingId.value).toBe(trackingId.value);
    expect(Object.keys(loaded!.toView()).sort()).toEqual(["confirmedAt", "trackingId"]);
    expect(await receipts.findByBallotSession(randomUUID())).toBeNull();

    // A second receipt reusing the same trackingId is rejected by the database.
    const otherVoter = await seedVoter(districtCode);
    const otherSession = buildDraftSession(otherVoter, randomUUID(), districtCode);
    await sessions.insertIfAbsent(otherSession);
    await expect(
      prisma.votingReceipt.create({
        data: {
          id: randomUUID(),
          ballotSessionId: otherSession.id,
          trackingId: trackingId.value, // duplicate
          confirmedAt: new Date(),
        },
      }),
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("supports the sealed-ballot save -> find -> delete lifecycle", async (ctx) => {
    if (skipReason || !sealedBallots) {
      return ctx.skip();
    }
    const ballotSessionId = randomUUID();
    const sealed: SealedBallot = {
      ballotSessionId,
      electionId: randomUUID(),
      districtCode: "BKK-01",
      choices: [
        { kind: BallotKind.GOVERNOR, candidateIds: [randomUUID()], noVote: false },
        { kind: BallotKind.COUNCIL, candidateIds: [], noVote: true },
      ],
      sealedAt: new Date().toISOString(),
    };

    // Initially absent.
    expect(await sealedBallots.findByBallotSession(ballotSessionId)).toBeNull();

    // Save then read back the payload (routing context + choices round-trip).
    await sealedBallots.save(sealed);
    const loaded = await sealedBallots.findByBallotSession(ballotSessionId);
    expect(loaded?.ballotSessionId).toBe(ballotSessionId);
    expect(loaded?.electionId).toBe(sealed.electionId);
    expect(loaded?.districtCode).toBe(sealed.districtCode);
    expect(loaded?.choices).toEqual(sealed.choices);
    expect(loaded?.sealedAt).toBe(sealed.sealedAt);

    // Save again (overwrite) stays single-rowed and idempotent on the unique key.
    await sealedBallots.save({ ...sealed, districtCode: "BKK-02" });
    const overwritten = await sealedBallots.findByBallotSession(ballotSessionId);
    expect(overwritten?.districtCode).toBe("BKK-02");

    // Delete removes it; a second delete is a no-op (idempotent).
    await sealedBallots.delete(ballotSessionId);
    expect(await sealedBallots.findByBallotSession(ballotSessionId)).toBeNull();
    await sealedBallots.delete(ballotSessionId);
  });
});
