/**
 * Integration test (task 4.4) — counting-results Prisma repositories on
 * PostgreSQL via Testcontainers.
 *
 * Spins up a throwaway PostgreSQL, applies every Prisma migration (foundation →
 * … → vote-crypto → counting-results), then proves the persistence-level
 * guarantees the unit relies on:
 *   1. IDEMPOTENT KEY-SHARE (data-model.md — unique(electionId, trusteeId)):
 *      saving the SAME trustee submission twice returns `{ inserted: false }` the
 *      second time, leaves a single row, and the distinct-trustee count stays 1.
 *   2. TALLY PERSISTENCE ROUND-TRIP: saveDecryptedResults persists the session
 *      DECRYPTED transition + TallyResult + DistrictResults atomically; after
 *      markPublished + saveSession, findPublishedResults returns the identity-free
 *      view (governor totals + turnout/no-vote + per-district council + merkle root).
 *   3. APPEND-ONLY AFTER PUBLISH (data-model.md): once the owning TallySession is
 *      PUBLISHED, a raw UPDATE / DELETE on TallyResult AND DistrictResult is
 *      rejected by the database trigger; the rows survive.
 *
 * Belongs to the integration tier (matched by the workspace glob
 * `**​/infrastructure/**​/__tests__/**​/*.spec.ts`). Requires Docker plus an
 * installed + generated Prisma client; when those prerequisites are absent the
 * suite skips each test instead of failing (mirrors the vote-crypto integration
 * suite).
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  encrypt,
  partialDecrypt,
  randomScalar,
  thresholdKeyPair,
} from "@election/crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { PrismaService } from "../../../../../core/infrastructure/persistence";
import {
  DistrictResult,
  KeyShareSubmission,
  TallyResult,
  TallySession,
  Threshold,
  TrusteeId,
  VerificationProof,
  VoteCount,
} from "../../../domain";
import type { PrismaKeyShareRepository } from "../prisma-key-share.repository";
import type { PrismaTallyResultRepository } from "../prisma-tally-result.repository";

const here = dirname(fileURLToPath(import.meta.url));
// __tests__ -> persistence -> infrastructure -> counting-results -> modules -> src -> api -> apps -> root
const repoRoot = resolve(here, "../../../../../../../../");

type StartedContainer = { getConnectionUri(): string; stop(): Promise<unknown> };

/** A k=2-of-n=3 threshold key for fixtures. */
const KEYPAIR = thresholdKeyPair(undefined, 2, 3);

/** Builds a trustee's KeyShareSubmission with one verifiable partial decryption. */
function buildSubmission(electionId: string, trusteeId: string, shareIndex: number): KeyShareSubmission {
  const ct = encrypt(KEYPAIR.pk, 1, randomScalar());
  const share = KEYPAIR.shares.find((s) => s.index === shareIndex)!;
  const partial = partialDecrypt(share, ct.c1);
  return KeyShareSubmission.create({
    electionId,
    trusteeId: TrusteeId.create(trusteeId).unwrap(),
    partials: [partial],
    submittedAt: new Date("2026-06-25T19:00:00.000Z"),
  });
}

/** Builds a DECRYPTED TallySession (READY → COLLECTING_SHARES → DECRYPTED). */
function buildDecryptedSession(electionId: string, merkleRoot: string): TallySession {
  const threshold = Threshold.create(2, 3).unwrap();
  const session = TallySession.ready({
    id: randomUUID(),
    electionId,
    threshold,
    createdAt: new Date("2026-06-25T00:00:00.000Z"),
  });
  session.collectShare().unwrap();
  session
    .markDecrypted({
      now: new Date("2026-06-25T20:00:00.000Z"),
      pollClosed: true,
      partialsCollected: 2,
      merkleRoot,
    })
    .unwrap();
  return session;
}

/** Builds the citywide governor TallyResult (turnout reconciled). */
function buildTallyResult(electionId: string, merkleRoot: string): TallyResult {
  const governorCounts = new Map<string, VoteCount>([
    ["cand-gov-1", VoteCount.create(7).unwrap()],
    ["cand-gov-2", VoteCount.create(3).unwrap()],
  ]);
  return TallyResult.create({
    electionId,
    governorCounts,
    turnout: VoteCount.create(12).unwrap(),
    noVoteGovernor: VoteCount.create(2).unwrap(),
    transcript: VerificationProof.create({
      merkleRoot,
      partialProofs: [],
      metadata: { electionId },
    }).unwrap(),
  });
}

/** Builds one district's council DistrictResult. */
function buildDistrictResult(electionId: string, districtCode: string): DistrictResult {
  return DistrictResult.create({
    electionId,
    districtCode,
    councilCounts: new Map<string, VoteCount>([
      ["cand-cnl-1", VoteCount.create(5).unwrap()],
      ["cand-cnl-2", VoteCount.create(4).unwrap()],
    ]),
    noVoteCouncil: VoteCount.create(3).unwrap(),
  });
}

describe("counting-results Prisma repositories (integration)", () => {
  let container: StartedContainer | undefined;
  let prisma: PrismaService | undefined;
  let results: PrismaTallyResultRepository | undefined;
  let keyShares: PrismaKeyShareRepository | undefined;
  let skipReason: string | null = null;

  beforeAll(async () => {
    try {
      const { PostgreSqlContainer } = await import("@testcontainers/postgresql");
      container = await new PostgreSqlContainer("postgres:16-alpine").start();

      process.env.DATABASE_URL = container.getConnectionUri();

      execFileSync("pnpm", ["prisma", "migrate", "deploy"], {
        cwd: repoRoot,
        stdio: "inherit",
        env: process.env,
      });

      const persistence = await import("../../../../../core/infrastructure/persistence");
      prisma = new persistence.PrismaService();
      await prisma.$connect();

      const { PrismaTallyResultRepository } = await import("../prisma-tally-result.repository");
      const { PrismaKeyShareRepository } = await import("../prisma-key-share.repository");
      results = new PrismaTallyResultRepository(prisma, new persistence.PrismaUnitOfWork(prisma));
      keyShares = new PrismaKeyShareRepository(prisma);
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

  it("idempotent key-share: a second save of the same trustee returns { inserted: false }", async (ctx) => {
    if (skipReason || !keyShares) {
      return ctx.skip();
    }
    const electionId = randomUUID();
    const submission = buildSubmission(electionId, "trustee-1", 1);

    const first = await keyShares.save(submission);
    expect(first.inserted).toBe(true);

    // Replaying the SAME (electionId, trusteeId) is a no-op.
    const second = await keyShares.save(buildSubmission(electionId, "trustee-1", 1));
    expect(second.inserted).toBe(false);

    // A different trustee inserts; distinct-trustee count reflects both.
    const other = await keyShares.save(buildSubmission(electionId, "trustee-2", 2));
    expect(other.inserted).toBe(true);

    expect(await keyShares.countByElection(electionId)).toBe(2);
    const listed = await keyShares.listByElection(electionId);
    expect(listed.map((s) => s.trusteeId.value).sort()).toEqual(["trustee-1", "trustee-2"]);
    // The partial decryption round-trips (point + DLEQ proof rehydrate).
    expect(listed[0]!.partials).toHaveLength(1);
    expect(listed[0]!.partials[0]!.index).toBeGreaterThan(0);
  });

  it("tally persistence round-trip: saveDecryptedResults then publish then findPublishedResults", async (ctx) => {
    if (skipReason || !results) {
      return ctx.skip();
    }
    const electionId = randomUUID();
    const merkleRoot = "a".repeat(64);

    const session = buildDecryptedSession(electionId, merkleRoot);
    const tallyResult = buildTallyResult(electionId, merkleRoot);
    const districtResults = [
      buildDistrictResult(electionId, "BKK-01"),
      buildDistrictResult(electionId, "BKK-02"),
    ];

    // Atomic DECRYPTED write (session + result entities in one unit of work).
    await results.saveDecryptedResults({ session, tallyResult, districtResults });

    // Not published yet → fail-closed public read.
    expect(await results.findPublishedResults(electionId)).toBeNull();

    // Publish: session-only transition.
    session.markPublished(new Date("2026-06-25T21:00:00.000Z")).unwrap();
    await results.saveSession(session);

    const view = await results.findPublishedResults(electionId);
    expect(view).not.toBeNull();
    expect(view!.electionId).toBe(electionId);
    expect(view!.governor.turnout).toBe(12);
    expect(view!.governor.noVote).toBe(2);
    expect(
      view!.governor.candidates.sort((a, b) => a.candidateId.localeCompare(b.candidateId)),
    ).toEqual([
      { candidateId: "cand-gov-1", count: 7 },
      { candidateId: "cand-gov-2", count: 3 },
    ]);
    expect(view!.districts.map((d) => d.districtCode)).toEqual(["BKK-01", "BKK-02"]);
    expect(view!.verification.merkleRoot).toBe(merkleRoot);
    expect(view!.publishedAt).toBe(new Date("2026-06-25T21:00:00.000Z").toISOString());

    // The session round-trips with its persisted state.
    const reloaded = await results.loadSession(electionId);
    expect(reloaded?.state).toBe("PUBLISHED");
    expect(reloaded?.merkleRoot).toBe(merkleRoot);
  });

  it("append-only: a raw UPDATE/DELETE on a PUBLISHED TallyResult is rejected by the trigger", async (ctx) => {
    if (skipReason || !prisma || !results) {
      return ctx.skip();
    }
    const electionId = randomUUID();
    const merkleRoot = "b".repeat(64);

    const session = buildDecryptedSession(electionId, merkleRoot);
    await results.saveDecryptedResults({
      session,
      tallyResult: buildTallyResult(electionId, merkleRoot),
      districtResults: [buildDistrictResult(electionId, "BKK-09")],
    });
    session.markPublished(new Date("2026-06-25T21:30:00.000Z")).unwrap();
    await results.saveSession(session);

    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "TallyResult" SET turnout = 999 WHERE "electionId" = $1::uuid`,
        electionId,
      ),
    ).rejects.toThrow(/append-only/);

    await expect(
      prisma.$executeRawUnsafe(`DELETE FROM "TallyResult" WHERE "electionId" = $1::uuid`, electionId),
    ).rejects.toThrow(/append-only/);

    // The published result survives both rejected mutations.
    const survived = await prisma.tallyResult.findUnique({ where: { electionId } });
    expect(survived?.turnout).toBe(12);
  });

  it("append-only: a raw UPDATE/DELETE on a PUBLISHED DistrictResult is rejected by the trigger", async (ctx) => {
    if (skipReason || !prisma || !results) {
      return ctx.skip();
    }
    const electionId = randomUUID();
    const merkleRoot = "c".repeat(64);

    const session = buildDecryptedSession(electionId, merkleRoot);
    await results.saveDecryptedResults({
      session,
      tallyResult: buildTallyResult(electionId, merkleRoot),
      districtResults: [buildDistrictResult(electionId, "BKK-21")],
    });
    session.markPublished(new Date("2026-06-25T22:00:00.000Z")).unwrap();
    await results.saveSession(session);

    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "DistrictResult" SET "noVoteCouncil" = 999 WHERE "electionId" = $1::uuid`,
        electionId,
      ),
    ).rejects.toThrow(/append-only/);

    await expect(
      prisma.$executeRawUnsafe(
        `DELETE FROM "DistrictResult" WHERE "electionId" = $1::uuid`,
        electionId,
      ),
    ).rejects.toThrow(/append-only/);

    const survived = await prisma.districtResult.findMany({ where: { electionId } });
    expect(survived).toHaveLength(1);
    expect(survived[0]!.noVoteCouncil).toBe(3);
  });
});
