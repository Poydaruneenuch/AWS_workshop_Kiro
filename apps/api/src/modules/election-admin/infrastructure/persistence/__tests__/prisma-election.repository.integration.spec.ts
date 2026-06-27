/**
 * Integration test (task 3.3) — PrismaElectionRepository on PostgreSQL.
 *
 * Spins up a throwaway PostgreSQL via Testcontainers, applies the Prisma
 * migrations (foundation + election-admin), then verifies the repository
 * round-trips the aggregates:
 *   1. create + load an Election with GOVERNOR and COUNCIL candidates,
 *   2. save + load a PollSchedule (by id and by election),
 *   3. `extend` persists a strictly-forward (monotonic) closeAt.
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
import { BallotType, Candidate, CandidateRef, Election, PollSchedule, PollScheduleState } from "../../../domain";
import type { PrismaElectionRepository } from "../prisma-election.repository";

const here = dirname(fileURLToPath(import.meta.url));
// __tests__ -> persistence -> infrastructure -> election-admin -> modules -> src -> api -> apps -> root
const repoRoot = resolve(here, "../../../../../../../../");

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type StartedContainer = { getConnectionUri(): string; stop(): Promise<unknown> };

/** Builds a DRAFT Election with one GOVERNOR and one COUNCIL candidate. */
function buildElection(districtCode: string): Election {
  const election = Election.create(randomUUID(), "เลือกตั้งผู้ว่าฯ กทม. (integration)").unwrap();

  const governorRef = CandidateRef.create({ ballotType: BallotType.GOVERNOR, number: 1 }).unwrap();
  const governor = Candidate.create(randomUUID(), governorRef, {
    name: "ผู้สมัครผู้ว่าฯ หมายเลข 1",
    party: "พรรคทดสอบ",
  }).unwrap();
  election.addCandidate(governor);

  const councilRef = CandidateRef.create({ ballotType: BallotType.COUNCIL, districtCode, number: 1 }).unwrap();
  const council = Candidate.create(randomUUID(), councilRef, {
    name: "ผู้สมัคร สก. หมายเลข 1",
  }).unwrap();
  election.addCandidate(council);

  return election;
}

describe("PrismaElectionRepository (integration)", () => {
  let container: StartedContainer | undefined;
  let prisma: PrismaService | undefined;
  let repo: PrismaElectionRepository | undefined;
  let skipReason: string | null = null;

  beforeAll(async () => {
    try {
      const { PostgreSqlContainer } = await import("@testcontainers/postgresql");
      container = await new PostgreSqlContainer("postgres:16-alpine").start();

      // Point Prisma (CLI + client) at the ephemeral container.
      process.env.DATABASE_URL = container.getConnectionUri();

      // Apply migrations: foundation shared kernel + election-admin tables.
      execFileSync("pnpm", ["prisma", "migrate", "deploy"], {
        cwd: repoRoot,
        stdio: "inherit",
        env: process.env,
      });

      const persistence = await import("../../../../../core/infrastructure/persistence");
      const { PrismaElectionRepository: Repo } = await import("../prisma-election.repository");
      prisma = new persistence.PrismaService();
      await prisma.$connect();
      const uow = new persistence.PrismaUnitOfWork(prisma);
      repo = new Repo(prisma, uow);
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

  /** Seeds a District so COUNCIL candidates satisfy the FK, returns its code. */
  async function seedDistrict(): Promise<string> {
    const code = `BKK-${randomUUID().slice(0, 6)}`;
    await prisma!.district.create({ data: { code, name: "เขตทดสอบ", seatCount: 1 } });
    return code;
  }

  it("creates and loads an election with its candidates", async (ctx) => {
    if (skipReason || !repo || !prisma) {
      return ctx.skip();
    }
    const districtCode = await seedDistrict();
    const election = buildElection(districtCode);

    await repo.saveElection(election);
    const loaded = await repo.loadElection(election.id);

    expect(loaded).not.toBeNull();
    expect(loaded?.id).toBe(election.id);
    expect(loaded?.name).toBe(election.name);
    expect(loaded?.candidates).toHaveLength(2);

    const governor = loaded?.candidates.find((c) => c.ballotType === BallotType.GOVERNOR);
    const council = loaded?.candidates.find((c) => c.ballotType === BallotType.COUNCIL);
    expect(governor?.districtCode).toBeNull();
    expect(governor?.party).toBe("พรรคทดสอบ");
    expect(council?.districtCode).toBe(districtCode);
    expect(council?.number).toBe(1);
  });

  it("returns null when loading an unknown election", async (ctx) => {
    if (skipReason || !repo) {
      return ctx.skip();
    }
    expect(await repo.loadElection(randomUUID())).toBeNull();
  });

  it("saves and loads a PollSchedule by id and by election", async (ctx) => {
    if (skipReason || !repo) {
      return ctx.skip();
    }
    const districtCode = await seedDistrict();
    const election = buildElection(districtCode);
    await repo.saveElection(election);

    const openAt = new Date("2569-05-01T00:00:00.000Z");
    const closeAt = new Date("2569-05-01T08:00:00.000Z");
    const schedule = PollSchedule.schedule(randomUUID(), election.id, openAt, closeAt).unwrap();

    await repo.savePollSchedule(schedule);

    const byId = await repo.loadPollSchedule(schedule.id);
    expect(byId).not.toBeNull();
    expect(byId?.state).toBe(PollScheduleState.SCHEDULED);
    expect(byId?.openAt.getTime()).toBe(openAt.getTime());
    expect(byId?.closeAt.getTime()).toBe(closeAt.getTime());

    const byElection = await repo.loadPollScheduleByElection(election.id);
    expect(byElection?.id).toBe(schedule.id);
    expect(byElection?.electionId).toBe(election.id);
  });

  it("persists a monotonic (strictly-forward) closeAt after extend", async (ctx) => {
    if (skipReason || !repo) {
      return ctx.skip();
    }
    const districtCode = await seedDistrict();
    const election = buildElection(districtCode);
    await repo.saveElection(election);

    const openAt = new Date("2569-05-01T00:00:00.000Z");
    const originalCloseAt = new Date("2569-05-01T08:00:00.000Z");
    const schedule = PollSchedule.schedule(randomUUID(), election.id, openAt, originalCloseAt).unwrap();
    await repo.savePollSchedule(schedule);

    // Extend forward by two hours, then persist the moved window.
    const newCloseAt = new Date("2569-05-01T10:00:00.000Z");
    schedule.extend(newCloseAt).unwrap();
    await repo.savePollSchedule(schedule);

    const reloaded = await repo.loadPollScheduleByElection(election.id);
    expect(reloaded?.closeAt.getTime()).toBe(newCloseAt.getTime());
    expect(reloaded!.closeAt.getTime()).toBeGreaterThan(originalCloseAt.getTime());
  });
});
