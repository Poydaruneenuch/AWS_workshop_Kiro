/**
 * Integration test (task 4.4) — PrismaUnitOfWork + append-only AuditEntry.
 *
 * Spins up a throwaway PostgreSQL via Testcontainers, applies the initial
 * Prisma migration (which creates the tables AND the AuditEntry append-only
 * trigger), then verifies:
 *   1. work performed inside `uow.run()` is committed,
 *   2. work is rolled back when `run()`'s callback throws,
 *   3. UPDATE / DELETE on AuditEntry are rejected at the database level.
 *
 * Belongs to the integration tier (Testcontainers). Requires Docker plus an
 * installed + generated Prisma client; when those prerequisites are absent the
 * suite skips each test instead of failing, so it is safe to collect anywhere.
 *
 * NOTE: the workspace integration include glob is
 * `**​/infrastructure/__tests__/**​/*.spec.ts`; this file lives under
 * `infrastructure/persistence/__tests__/`. Broaden that glob to
 * `**​/infrastructure/**​/__tests__/**​/*.spec.ts` (and the unit-project
 * exclude likewise) for `--project integration` to pick it up exclusively.
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { PrismaService } from "../prisma.service";
import type {
  PrismaUnitOfWork,
  fromTransactionContext as FromTransactionContext,
} from "../prisma-unit-of-work";

const here = dirname(fileURLToPath(import.meta.url));
// __tests__ -> persistence -> infrastructure -> core -> src -> api -> apps -> root
const repoRoot = resolve(here, "../../../../../../../");

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type StartedContainer = { getConnectionUri(): string; stop(): Promise<unknown> };

describe("PrismaUnitOfWork (integration)", () => {
  let container: StartedContainer | undefined;
  let prisma: PrismaService | undefined;
  let uow: PrismaUnitOfWork | undefined;
  let fromCtx: typeof FromTransactionContext | undefined;
  let skipReason: string | null = null;

  beforeAll(async () => {
    try {
      const { PostgreSqlContainer } = await import("@testcontainers/postgresql");
      container = await new PostgreSqlContainer("postgres:16-alpine").start();

      // Point Prisma (CLI + client) at the ephemeral container.
      process.env.DATABASE_URL = container.getConnectionUri();

      // Apply migrations: creates tables + the AuditEntry append-only trigger.
      execFileSync("pnpm", ["prisma", "migrate", "deploy"], {
        cwd: repoRoot,
        stdio: "inherit",
        env: process.env,
      });

      const persistence = await import("../index");
      fromCtx = persistence.fromTransactionContext;
      prisma = new persistence.PrismaService();
      await prisma.$connect();
      uow = new persistence.PrismaUnitOfWork(prisma);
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

  it("commits writes performed inside run()", async (ctx) => {
    if (skipReason || !uow || !prisma || !fromCtx) {
      return ctx.skip();
    }
    const code = `BKK-C${randomUUID().slice(0, 4)}`;
    const hash = `hash-${randomUUID()}`;

    await uow.run(async (txCtx) => {
      const tx = fromCtx!(txCtx);
      await tx.district.create({
        data: { code, name: "Commit District", seatCount: 2 },
      });
      await tx.voter.create({
        data: { nationalIdHash: hash, districtCode: code },
      });
    });

    const district = await prisma.district.findUnique({ where: { code } });
    const voter = await prisma.voter.findUnique({
      where: { nationalIdHash: hash },
    });
    expect(district).not.toBeNull();
    expect(voter).not.toBeNull();
    expect(voter?.districtCode).toBe(code);
  });

  it("rolls back every write when run()'s callback throws", async (ctx) => {
    if (skipReason || !uow || !prisma || !fromCtx) {
      return ctx.skip();
    }
    const code = `BKK-R${randomUUID().slice(0, 4)}`;
    const boom = new Error("intentional rollback");

    await expect(
      uow.run(async (txCtx) => {
        const tx = fromCtx!(txCtx);
        await tx.district.create({
          data: { code, name: "Rollback District", seatCount: 1 },
        });
        throw boom;
      }),
    ).rejects.toBe(boom);

    const district = await prisma.district.findUnique({ where: { code } });
    expect(district).toBeNull();
  });

  it("rejects UPDATE and DELETE on AuditEntry (append-only)", async (ctx) => {
    if (skipReason || !prisma) {
      return ctx.skip();
    }
    const entry = await prisma.auditEntry.create({
      data: {
        actorType: "SYSTEM",
        action: "IntegrationTestAction",
        prevHash: "0".repeat(64),
        entryHash: "1".repeat(64),
        metadata: { source: "integration-test" },
      },
    });

    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "AuditEntry" SET "action" = 'tampered' WHERE "id" = ${entry.id}`,
      ),
    ).rejects.toThrow();

    await expect(
      prisma.$executeRawUnsafe(
        `DELETE FROM "AuditEntry" WHERE "id" = ${entry.id}`,
      ),
    ).rejects.toThrow();

    // The row is still intact and unmodified.
    const stored = await prisma.auditEntry.findUnique({
      where: { id: entry.id },
    });
    expect(stored).not.toBeNull();
    expect(stored?.action).toBe("IntegrationTestAction");
  });
});
