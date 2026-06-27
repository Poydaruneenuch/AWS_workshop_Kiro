/**
 * Integration test (task 3.3) — public-dashboard projection persistence + cache
 * on PostgreSQL + Redis via Testcontainers.
 *
 * Spins up a throwaway PostgreSQL (applies every Prisma migration, foundation →
 * … → counting-results → public_dashboard) and a throwaway Redis, then proves
 * the Wave-3 infrastructure guarantees the unit relies on:
 *   1. UPSERT IDEMPOTENCY (data-model.md — unique(electionId), P-PD3): saving the
 *      SAME electionId twice leaves a SINGLE row carrying the LATEST snapshot
 *      (never a duplicate).
 *   2. REPOSITORY ROUND-TRIP: a saved projection rehydrates to an equal
 *      PublicResultsView (snapshot deserialized verbatim); an unknown election
 *      reads back as null (fail-closed).
 *   3. CACHE set / get / invalidate over the foundation RedisCacheStore:
 *      set→get round-trips the projection under `dashboard:results:{id}`;
 *      invalidate drops it (next get misses).
 *
 * Belongs to the integration tier (matched by the workspace glob
 * `**​/infrastructure/**​/__tests__/**​/*.spec.ts`). Requires Docker plus an
 * installed + generated Prisma client; when those prerequisites are absent the
 * suite skips each test instead of failing (mirrors the counting-results /
 * ballot-voting integration suites).
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { Redis } from "ioredis";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import type { PrismaService } from "../../../../../core/infrastructure/persistence";
import type { PublicResultsView } from "../../../domain";
import { DASHBOARD_CACHE_PREFIX } from "../../cache/redis-dashboard-projection.cache";
import type { RedisDashboardProjectionCache } from "../../cache/redis-dashboard-projection.cache";
import type { PrismaDashboardProjectionRepository } from "../prisma-dashboard-projection.repository";

const here = dirname(fileURLToPath(import.meta.url));
// __tests__ -> persistence -> infrastructure -> public-dashboard -> modules -> src -> api -> apps -> root
const repoRoot = resolve(here, "../../../../../../../../");

const REDIS_PORT = 6379;

type StartedPg = { getConnectionUri(): string; stop(): Promise<unknown> };

const ELECTION = "11111111-1111-1111-1111-111111111111";

/** Builds an identity-free PublicResultsView fixture. */
function viewOf(overrides: Partial<PublicResultsView> = {}): PublicResultsView {
  return {
    electionId: ELECTION,
    governor: {
      candidates: [
        { candidateId: "G1", number: 1, name: "ก", count: 1200 },
        { candidateId: "G2", number: 2, name: "ข", count: 800 },
      ],
      noVote: 50,
      turnout: 2050,
    },
    districts: [
      {
        districtCode: "BKK-01",
        candidates: [{ candidateId: "C1", number: 1, name: "ค", count: 300 }],
        noVote: 10,
      },
    ],
    verification: { merkleRoot: "abc123" },
    publishedAt: "2026-06-25T18:00:00.000Z",
    lastUpdatedAt: "2026-06-25T18:05:00.000Z",
    ...overrides,
  };
}

describe("public-dashboard projection persistence + cache (integration)", () => {
  let pg: StartedPg | undefined;
  let redisContainer: StartedTestContainer | undefined;
  let prisma: PrismaService | undefined;
  let redis: Redis | undefined;
  let repository: PrismaDashboardProjectionRepository | undefined;
  let cache: RedisDashboardProjectionCache | undefined;
  let skipReason: string | null = null;

  beforeAll(async () => {
    try {
      const { PostgreSqlContainer } = await import("@testcontainers/postgresql");
      pg = await new PostgreSqlContainer("postgres:16-alpine").start();
      process.env.DATABASE_URL = pg.getConnectionUri();

      execFileSync("pnpm", ["prisma", "migrate", "deploy"], {
        cwd: repoRoot,
        stdio: "inherit",
        env: process.env,
      });

      const persistence = await import("../../../../../core/infrastructure/persistence");
      prisma = new persistence.PrismaService();
      await prisma.$connect();

      redisContainer = await new GenericContainer("redis:7").withExposedPorts(REDIS_PORT).start();
      redis = new Redis({
        host: redisContainer.getHost(),
        port: redisContainer.getMappedPort(REDIS_PORT),
        maxRetriesPerRequest: 2,
      });

      const { RedisCacheStore } = await import("../../../../../core/infrastructure/cache/redis-cache.store");
      const { PrismaDashboardProjectionRepository } = await import(
        "../prisma-dashboard-projection.repository"
      );
      const { RedisDashboardProjectionCache } = await import(
        "../../cache/redis-dashboard-projection.cache"
      );
      repository = new PrismaDashboardProjectionRepository(prisma);
      cache = new RedisDashboardProjectionCache(new RedisCacheStore({ client: redis }));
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
    if (redis) {
      await redis.quit();
    }
    if (redisContainer) {
      await redisContainer.stop();
    }
    if (pg) {
      await pg.stop();
    }
  });

  afterEach(async () => {
    if (!skipReason && redis) {
      await redis.flushall();
    }
    if (!skipReason && prisma) {
      await prisma.dashboardResults.deleteMany({});
    }
  });

  it("upsert is idempotent: saving the same electionId twice leaves one row with the latest snapshot", async (ctx) => {
    if (skipReason || !repository || !prisma) {
      return ctx.skip();
    }

    await repository.save(viewOf());
    // Second save of the SAME election with a newer refresh time + updated count.
    await repository.save(
      viewOf({
        lastUpdatedAt: "2026-06-25T19:00:00.000Z",
        governor: {
          candidates: [
            { candidateId: "G1", number: 1, name: "ก", count: 1500 },
            { candidateId: "G2", number: 2, name: "ข", count: 800 },
          ],
          noVote: 50,
          turnout: 2350,
        },
      }),
    );

    const rows = await prisma.dashboardResults.findMany({ where: { electionId: ELECTION } });
    expect(rows).toHaveLength(1);

    const stored = await repository.findByElection(ELECTION);
    expect(stored!.lastUpdatedAt).toBe("2026-06-25T19:00:00.000Z");
    expect(stored!.governor.turnout).toBe(2350);
    expect(stored!.governor.candidates[0]!.count).toBe(1500);
  });

  it("round-trips a projection (save → findByElection) and returns null for an unknown election", async (ctx) => {
    if (skipReason || !repository) {
      return ctx.skip();
    }

    await repository.save(viewOf());

    await expect(repository.findByElection(ELECTION)).resolves.toEqual(viewOf());
    await expect(repository.findByElection(randomUUID())).resolves.toBeNull();
  });

  it("cache set/get round-trips and invalidate drops the entry", async (ctx) => {
    if (skipReason || !cache || !redis) {
      return ctx.skip();
    }

    await expect(cache.get(ELECTION)).resolves.toBeNull();

    await cache.set(ELECTION, viewOf());
    expect(await redis.exists(`${DASHBOARD_CACHE_PREFIX}${ELECTION}`)).toBe(1);
    await expect(cache.get(ELECTION)).resolves.toEqual(viewOf());

    await cache.invalidate(ELECTION);
    expect(await redis.exists(`${DASHBOARD_CACHE_PREFIX}${ELECTION}`)).toBe(0);
    await expect(cache.get(ELECTION)).resolves.toBeNull();
  });

  it("applies a TTL safety-net on cache set", async (ctx) => {
    if (skipReason || !cache || !redis) {
      return ctx.skip();
    }

    await cache.set(ELECTION, viewOf());

    const ttl = await redis.ttl(`${DASHBOARD_CACHE_PREFIX}${ELECTION}`);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(300);
  });
});
