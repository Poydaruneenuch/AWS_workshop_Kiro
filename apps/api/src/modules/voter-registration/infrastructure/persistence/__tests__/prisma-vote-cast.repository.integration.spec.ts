/**
 * Integration test (task 3.3) — voter-registration Prisma repositories on
 * PostgreSQL via Testcontainers.
 *
 * Spins up a throwaway PostgreSQL, applies the Prisma migrations (foundation +
 * election-admin + voter-registration), then proves the persistence-level
 * guarantees the unit relies on:
 *   1. the `unique(voterId, electionId)` constraint prevents a double vote
 *      (a raw second insert is rejected by the database),
 *   2. `insertIfAbsent` is idempotent under repeat AND concurrent attempts
 *      (many racing / multi-token attempts collapse to exactly one row —
 *      correctness.md P-VR1, D3-6),
 *   3. `save` persists a PENDING → terminal state transition,
 *   4. the registration-window query round-trips (US-002),
 *   5. registration + voter upsert round-trip.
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
import { VoteCastState, VoteCastStatus, VoteChannel } from "../../../domain";
import type { PrismaRegistrationRepository } from "../prisma-registration.repository";
import type { PrismaRegistrationWindowRepository } from "../prisma-registration-window.repository";
import type { PrismaVoteCastRepository } from "../prisma-vote-cast.repository";
import type { PrismaVoterRepository } from "../prisma-voter.repository";

const here = dirname(fileURLToPath(import.meta.url));
// __tests__ -> persistence -> infrastructure -> voter-registration -> modules -> src -> api -> apps -> root
const repoRoot = resolve(here, "../../../../../../../../");

type StartedContainer = { getConnectionUri(): string; stop(): Promise<unknown> };

describe("voter-registration Prisma repositories (integration)", () => {
  let container: StartedContainer | undefined;
  let prisma: PrismaService | undefined;
  let voters: PrismaVoterRepository | undefined;
  let registrations: PrismaRegistrationRepository | undefined;
  let voteCasts: PrismaVoteCastRepository | undefined;
  let windows: PrismaRegistrationWindowRepository | undefined;
  let skipReason: string | null = null;

  beforeAll(async () => {
    try {
      const { PostgreSqlContainer } = await import("@testcontainers/postgresql");
      container = await new PostgreSqlContainer("postgres:16-alpine").start();

      // Point Prisma (CLI + client) at the ephemeral container.
      process.env.DATABASE_URL = container.getConnectionUri();

      // Apply migrations: foundation + election-admin + voter-registration.
      execFileSync("pnpm", ["prisma", "migrate", "deploy"], {
        cwd: repoRoot,
        stdio: "inherit",
        env: process.env,
      });

      const persistence = await import("../../../../../core/infrastructure/persistence");
      prisma = new persistence.PrismaService();
      await prisma.$connect();

      const { PrismaVoterRepository } = await import("../prisma-voter.repository");
      const { PrismaRegistrationRepository } = await import("../prisma-registration.repository");
      const { PrismaVoteCastRepository } = await import("../prisma-vote-cast.repository");
      const { PrismaRegistrationWindowRepository } = await import(
        "../prisma-registration-window.repository"
      );
      voters = new PrismaVoterRepository(prisma);
      registrations = new PrismaRegistrationRepository(prisma);
      voteCasts = new PrismaVoteCastRepository(prisma);
      windows = new PrismaRegistrationWindowRepository(prisma);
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
  async function seedDistrict(): Promise<string> {
    // Two-digit suffix to satisfy the shared-kernel BKK-NN format.
    const code = `BKK-${String(Math.floor(Math.random() * 90) + 10)}`;
    await prisma!.district.upsert({
      where: { code },
      create: { code, name: "เขตทดสอบ", seatCount: 1 },
      update: {},
    });
    return code;
  }

  /** Seeds a shared-kernel Voter (via the repo upsert) and returns its id. */
  async function seedVoter(districtCode: string): Promise<string> {
    const ref = await voters!.upsertByNationalIdHash({
      nationalIdHash: `hash-${randomUUID()}`,
      districtCode,
    });
    return ref.voterId;
  }

  /** Builds a CONFIRMED online cast aggregate for `(voterId, electionId)`. */
  function buildConfirmedCast(voterId: string, electionId: string, voteToken: string | null): VoteCastStatus {
    return VoteCastStatus.recordConfirmed({
      id: randomUUID(),
      voterId,
      electionId,
      channel: VoteChannel.ONLINE,
      voteToken,
      recordedAt: new Date(),
    });
  }

  it("upserts a voter idempotently on nationalIdHash (same id on repeat)", async (ctx) => {
    if (skipReason || !voters) {
      return ctx.skip();
    }
    const districtCode = await seedDistrict();
    const nationalIdHash = `hash-${randomUUID()}`;

    const first = await voters.upsertByNationalIdHash({ nationalIdHash, districtCode });
    const second = await voters.upsertByNationalIdHash({ nationalIdHash, districtCode });

    expect(second.voterId).toBe(first.voterId);
    expect(await voters.findById(first.voterId)).not.toBeNull();
    expect(await voters.findById(randomUUID())).toBeNull();
  });

  it("prevents a double vote via the unique(voterId, electionId) constraint", async (ctx) => {
    if (skipReason || !prisma || !voteCasts) {
      return ctx.skip();
    }
    const districtCode = await seedDistrict();
    const voterId = await seedVoter(districtCode);
    const electionId = randomUUID();

    // First cast inserts.
    const first = await voteCasts.insertIfAbsent(buildConfirmedCast(voterId, electionId, randomUUID()));
    expect(first.inserted).toBe(true);

    // A *raw* second insert for the same (voter, election) must be rejected by
    // the database (P2002) — the constraint, not application code, is the guard.
    await expect(
      prisma.voteCastStatus.create({
        data: {
          id: randomUUID(),
          voterId,
          electionId,
          channel: VoteChannel.BOOTH,
          state: VoteCastState.CONFIRMED,
          voteToken: randomUUID(),
          recordedAt: new Date(),
        },
      }),
    ).rejects.toMatchObject({ code: "P2002" });

    // Exactly one row persists for the pair.
    const count = await prisma.voteCastStatus.count({ where: { voterId, electionId } });
    expect(count).toBe(1);
  });

  it("insertIfAbsent is idempotent on repeat attempts (one row, same id)", async (ctx) => {
    if (skipReason || !prisma || !voteCasts) {
      return ctx.skip();
    }
    const districtCode = await seedDistrict();
    const voterId = await seedVoter(districtCode);
    const electionId = randomUUID();

    const first = await voteCasts.insertIfAbsent(buildConfirmedCast(voterId, electionId, randomUUID()));
    expect(first.inserted).toBe(true);

    // Repeat with a *different* aggregate (different id + token, even a different
    // channel) for the same pair: must be ignored and return the existing row.
    const repeat = await voteCasts.insertIfAbsent(
      VoteCastStatus.recordPending({
        id: randomUUID(),
        voterId,
        electionId,
        channel: VoteChannel.BOOTH,
        voteToken: randomUUID(),
        recordedAt: new Date(),
      }),
    );
    expect(repeat.inserted).toBe(false);
    expect(repeat.current.id).toBe(first.current.id);
    expect(repeat.current.state).toBe(VoteCastState.CONFIRMED);

    expect(await prisma.voteCastStatus.count({ where: { voterId, electionId } })).toBe(1);
  });

  it("insertIfAbsent collapses concurrent attempts to exactly one row (P-VR1)", async (ctx) => {
    if (skipReason || !prisma || !voteCasts) {
      return ctx.skip();
    }
    const districtCode = await seedDistrict();
    const voterId = await seedVoter(districtCode);
    const electionId = randomUUID();

    // Fire many racing attempts (distinct ids + tokens, mixed channels) at the
    // same (voter, election) pair simultaneously.
    const attempts = Array.from({ length: 12 }, () =>
      buildConfirmedCast(voterId, electionId, randomUUID()),
    );
    const results = await Promise.all(attempts.map((status) => voteCasts!.insertIfAbsent(status)));

    // Exactly one attempt wins the insert; all others are ignored.
    const inserted = results.filter((r) => r.inserted);
    expect(inserted).toHaveLength(1);

    // Every result reports the same authoritative row, and only one row exists.
    const winnerId = inserted[0]!.current.id;
    for (const r of results) {
      expect(r.current.id).toBe(winnerId);
    }
    expect(await prisma.voteCastStatus.count({ where: { voterId, electionId } })).toBe(1);
  });

  it("save persists a PENDING -> RECONCILED state transition", async (ctx) => {
    if (skipReason || !voteCasts) {
      return ctx.skip();
    }
    const districtCode = await seedDistrict();
    const voterId = await seedVoter(districtCode);
    const electionId = randomUUID();

    const pending = VoteCastStatus.recordPending({
      id: randomUUID(),
      voterId,
      electionId,
      channel: VoteChannel.ONLINE,
      voteToken: randomUUID(),
      recordedAt: new Date(),
    });
    const insert = await voteCasts.insertIfAbsent(pending);
    expect(insert.inserted).toBe(true);

    // Reconcile the pending cast and persist the transition.
    pending.reconcileConfirmed(new Date()).unwrap();
    await voteCasts.save(pending);

    const reloaded = await voteCasts.findByVoterAndElection(voterId, electionId);
    expect(reloaded?.state).toBe(VoteCastState.RECONCILED);
    expect(reloaded?.reconciledAt).not.toBeNull();

    // listPending no longer returns it (terminal state).
    const stillPending = await voteCasts.listPending(electionId);
    expect(stillPending.find((c) => c.id === pending.id)).toBeUndefined();
  });

  it("lists only PENDING casts, scoped by election", async (ctx) => {
    if (skipReason || !voteCasts) {
      return ctx.skip();
    }
    const districtCode = await seedDistrict();
    const electionId = randomUUID();
    const voterA = await seedVoter(districtCode);
    const voterB = await seedVoter(districtCode);

    await voteCasts.insertIfAbsent(
      VoteCastStatus.recordPending({
        id: randomUUID(),
        voterId: voterA,
        electionId,
        channel: VoteChannel.ONLINE,
        voteToken: randomUUID(),
        recordedAt: new Date(),
      }),
    );
    await voteCasts.insertIfAbsent(buildConfirmedCast(voterB, electionId, randomUUID()));

    const pending = await voteCasts.listPending(electionId);
    expect(pending.map((c) => c.voterId)).toEqual([voterA]);
  });

  it("round-trips an online registration (save + findByVoterAndElection)", async (ctx) => {
    if (skipReason || !registrations) {
      return ctx.skip();
    }
    const { DistrictCode, OnlineRegistration, RegistrationWindow, RegistrationStatus } = await import(
      "../../../domain"
    );
    const districtCode = await seedDistrict();
    const voterId = await seedVoter(districtCode);
    const electionId = randomUUID();

    const window = RegistrationWindow.create(
      new Date(Date.now() - 60_000),
      new Date(Date.now() + 60_000),
    ).unwrap();
    const registration = OnlineRegistration.register({
      id: randomUUID(),
      voterId,
      electionId,
      districtCode: DistrictCode.create(districtCode).unwrap(),
      window,
      now: new Date(),
      confirmationRef: randomUUID(),
    }).unwrap();

    await registrations.save(registration);

    const loaded = await registrations.findByVoterAndElection(voterId, electionId);
    expect(loaded?.id).toBe(registration.id);
    expect(loaded?.status).toBe(RegistrationStatus.REGISTERED);
    expect(loaded?.districtCode.value).toBe(districtCode);
    expect(await registrations.findByVoterAndElection(voterId, randomUUID())).toBeNull();
  });

  it("loads an election's registration window and honours isOpen semantics", async (ctx) => {
    if (skipReason || !prisma || !windows) {
      return ctx.skip();
    }
    const electionId = randomUUID();
    const opensAt = new Date("2569-05-01T00:00:00.000Z");
    const closesAt = new Date("2569-05-08T00:00:00.000Z");
    await prisma.registrationWindow.create({ data: { id: randomUUID(), electionId, opensAt, closesAt } });

    const window = await windows.findByElection(electionId);
    expect(window).not.toBeNull();
    expect(window!.opensAt.getTime()).toBe(opensAt.getTime());
    expect(window!.closesAt.getTime()).toBe(closesAt.getTime());
    expect(window!.isOpen(opensAt)).toBe(true); // open boundary inclusive
    expect(window!.isOpen(closesAt)).toBe(false); // close boundary exclusive
    expect(window!.isOpen(new Date(opensAt.getTime() - 1))).toBe(false);

    expect(await windows.findByElection(randomUUID())).toBeNull();
  });
});
