/**
 * Integration test (task 4.3) — vote-crypto Prisma repositories on PostgreSQL
 * via Testcontainers.
 *
 * Spins up a throwaway PostgreSQL, applies all Prisma migrations (foundation →
 * … → vote-crypto), then proves the persistence-level guarantees the unit
 * relies on:
 *   1. IDEMPOTENT SUBMIT (D3-7): appending the same `voteToken` twice returns
 *      `inserted: false` the second time, leaves a single EncryptedVote row, and
 *      does NOT advance the log sequence twice.
 *   2. ATOMIC VOTE + LOG APPEND (P-VC2): each EncryptedVote yields exactly one
 *      ImmutableLogEntry, the `prevHash`/`entryHash` chain links correctly across
 *      multiple appends, and the chain verifies via the domain
 *      `ImmutableLogChain.verifyChain`.
 *   3. APPEND-ONLY (data-model.md): a raw UPDATE / DELETE on `ImmutableLogEntry`
 *      and `LogCheckpoint` is rejected by the database trigger.
 *   4. UNLINKABILITY SCHEMA GATE (P-VC1): the `EncryptedVote` table has NO
 *      `voterId` / `nationalIdHash` / `ballotSessionId` column.
 *
 * Belongs to the integration tier (matched by the workspace glob
 * `**​/infrastructure/**​/__tests__/**​/*.spec.ts`). Requires Docker plus an
 * installed + generated Prisma client; when those prerequisites are absent the
 * suite skips each test instead of failing.
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { PrismaService } from "../../../../../core/infrastructure/persistence";
import {
  BallotProof,
  EncryptedBallot,
  EncryptedVote,
  ImmutableLogChain,
  ImmutableLogEntry,
  VoteToken,
} from "../../../domain";
import type { PrismaBulletinCheckpointRepository } from "../prisma-bulletin-checkpoint.repository";
import type { PrismaEncryptedVoteLogRepository } from "../prisma-encrypted-vote-log.repository";

const here = dirname(fileURLToPath(import.meta.url));
// __tests__ -> persistence -> infrastructure -> vote-crypto -> modules -> src -> api -> apps -> root
const repoRoot = resolve(here, "../../../../../../../../");

type StartedContainer = { getConnectionUri(): string; stop(): Promise<unknown> };

/** Builds an EncryptedVote with a structurally-valid placeholder ballot. */
function buildVote(voteToken: string, electionId: string, districtCode = "BKK-01"): EncryptedVote {
  const ciphertext = EncryptedBallot.create({
    governor: { c1: `g1-${voteToken}`, c2: `g2-${voteToken}` },
    council: [{ c1: `k1-${voteToken}`, c2: `k2-${voteToken}` }],
  }).unwrap();
  const proof = BallotProof.create({
    governor: { challenges: ["1"], responses: ["2"] },
    council: [{ challenges: ["3"], responses: ["4"] }],
  }).unwrap();
  return EncryptedVote.create({
    voteToken: VoteToken.create(voteToken).unwrap(),
    electionId,
    districtCode,
    ciphertext,
    proof,
    submittedAt: new Date("2026-06-25T09:00:00.000Z"),
  });
}

describe("vote-crypto Prisma repositories (integration)", () => {
  let container: StartedContainer | undefined;
  let prisma: PrismaService | undefined;
  let log: PrismaEncryptedVoteLogRepository | undefined;
  let checkpoints: PrismaBulletinCheckpointRepository | undefined;
  let skipReason: string | null = null;

  beforeAll(async () => {
    try {
      const { PostgreSqlContainer } = await import("@testcontainers/postgresql");
      container = await new PostgreSqlContainer("postgres:16-alpine").start();

      // Point Prisma (CLI + client) at the ephemeral container.
      process.env.DATABASE_URL = container.getConnectionUri();

      // Apply every migration, ending with vote-crypto.
      execFileSync("pnpm", ["prisma", "migrate", "deploy"], {
        cwd: repoRoot,
        stdio: "inherit",
        env: process.env,
      });

      const persistence = await import("../../../../../core/infrastructure/persistence");
      prisma = new persistence.PrismaService();
      await prisma.$connect();

      const { PrismaEncryptedVoteLogRepository } = await import(
        "../prisma-encrypted-vote-log.repository"
      );
      const { PrismaBulletinCheckpointRepository } = await import(
        "../prisma-bulletin-checkpoint.repository"
      );
      log = new PrismaEncryptedVoteLogRepository(prisma);
      checkpoints = new PrismaBulletinCheckpointRepository(prisma);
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

  it("appends a vote + exactly one chained log entry atomically", async (ctx) => {
    if (skipReason || !prisma || !log) {
      return ctx.skip();
    }
    const electionId = randomUUID();
    const token = `vt-${randomUUID()}`;

    const result = await log.appendAtomic(buildVote(token, electionId));
    expect(result.inserted).toBe(true);
    expect(result.entry.voteToken).toBe(token);
    // First entry chains off the genesis predecessor.
    expect(result.entry.prevHash).toBe(ImmutableLogChain.GENESIS_PREV_HEX);

    // Exactly one EncryptedVote row and one ImmutableLogEntry row for the token.
    expect(await prisma.encryptedVote.count({ where: { voteToken: token } })).toBe(1);
    expect(await prisma.immutableLogEntry.count({ where: { voteToken: token } })).toBe(1);

    // The vote round-trips identity-free.
    const reloaded = await log.findByVoteToken(token);
    expect(reloaded?.electionId).toBe(electionId);
    expect((reloaded?.ciphertext.governor as { c1: string }).c1).toBe(`g1-${token}`);
  });

  it("idempotent submit: appending the same voteToken twice does not duplicate or advance the sequence", async (ctx) => {
    if (skipReason || !prisma || !log) {
      return ctx.skip();
    }
    const electionId = randomUUID();
    const token = `vt-${randomUUID()}`;

    const first = await log.appendAtomic(buildVote(token, electionId));
    expect(first.inserted).toBe(true);
    const sequenceAfterFirst = await prisma.immutableLogEntry.aggregate({
      _max: { sequence: true },
    });

    // Second append of the SAME token is ignored and returns the existing entry.
    const second = await log.appendAtomic(buildVote(token, electionId));
    expect(second.inserted).toBe(false);
    expect(second.entry.sequence).toBe(first.entry.sequence);

    // No duplicate vote row and the global max sequence did not advance.
    expect(await prisma.encryptedVote.count({ where: { voteToken: token } })).toBe(1);
    expect(await prisma.immutableLogEntry.count({ where: { voteToken: token } })).toBe(1);
    const sequenceAfterSecond = await prisma.immutableLogEntry.aggregate({
      _max: { sequence: true },
    });
    expect(sequenceAfterSecond._max.sequence).toBe(sequenceAfterFirst._max.sequence);
  });

  it("chains multiple appends so the global log verifies via ImmutableLogChain.verifyChain", async (ctx) => {
    if (skipReason || !prisma || !log) {
      return ctx.skip();
    }
    const electionId = randomUUID();
    const tokens = Array.from({ length: 5 }, () => `vt-${randomUUID()}`);
    for (const token of tokens) {
      const r = await log.appendAtomic(buildVote(token, electionId));
      expect(r.inserted).toBe(true);
    }

    // Per-election view: ascending sequence order + a matching Merkle root.
    const entries = await log.listEntries(electionId);
    expect(entries).toHaveLength(tokens.length);
    for (let i = 1; i < entries.length; i += 1) {
      expect(entries[i]!.sequence > entries[i - 1]!.sequence).toBe(true);
    }
    const root = await log.getMerkleRoot(electionId);
    expect(root).toBe(ImmutableLogChain.merkleRoot(entries));

    // The chain is GLOBAL (ImmutableLogEntry has no electionId): prevHash/entryHash
    // link every append regardless of election, so chain integrity is verified
    // over the whole log from genesis (P-VC2), not a per-election subset.
    const rows = await prisma.immutableLogEntry.findMany({ orderBy: { sequence: "asc" } });
    const globalEntries = rows.map((row) =>
      ImmutableLogEntry.rehydrate({
        sequence: row.sequence,
        voteToken: row.voteToken,
        leafHash: row.leafHash,
        prevHash: row.prevHash,
        entryHash: row.entryHash,
        createdAt: row.createdAt,
      }),
    );
    expect(globalEntries.length >= tokens.length).toBe(true);
    expect(globalEntries[0]!.prevHash).toBe(ImmutableLogChain.GENESIS_PREV_HEX);
    expect(ImmutableLogChain.verifyChain(globalEntries)).toBe(true);

    // The reader port exposes the votes identity-free.
    const records = await log.listEncryptedVotes(electionId);
    expect(records).toHaveLength(tokens.length);
    expect(records.every((r) => "voteToken" in r && !("voterId" in r))).toBe(true);
  });

  it("rejects a raw UPDATE/DELETE on ImmutableLogEntry (append-only trigger)", async (ctx) => {
    if (skipReason || !prisma || !log) {
      return ctx.skip();
    }
    const token = `vt-${randomUUID()}`;
    await log.appendAtomic(buildVote(token, randomUUID()));

    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "ImmutableLogEntry" SET "leafHash" = 'tampered' WHERE "voteToken" = $1`,
        token,
      ),
    ).rejects.toThrow(/append-only/);

    await expect(
      prisma.$executeRawUnsafe(`DELETE FROM "ImmutableLogEntry" WHERE "voteToken" = $1`, token),
    ).rejects.toThrow(/append-only/);

    // The entry survives both rejected mutations.
    expect(await prisma.immutableLogEntry.count({ where: { voteToken: token } })).toBe(1);
  });

  it("rejects a raw UPDATE/DELETE on LogCheckpoint (append-only trigger)", async (ctx) => {
    if (skipReason || !prisma || !checkpoints) {
      return ctx.skip();
    }
    const electionId = randomUUID();
    const id = randomUUID();
    await checkpoints.save({
      id,
      electionId,
      upToSequence: 1n,
      merkleRoot: "a".repeat(64),
      publishedAt: new Date(),
    });

    await expect(
      prisma.$executeRawUnsafe(
        `UPDATE "LogCheckpoint" SET "merkleRoot" = 'tampered' WHERE "id" = $1::uuid`,
        id,
      ),
    ).rejects.toThrow(/append-only/);

    await expect(
      prisma.$executeRawUnsafe(`DELETE FROM "LogCheckpoint" WHERE "id" = $1::uuid`, id),
    ).rejects.toThrow(/append-only/);

    // findLatest still returns the persisted checkpoint.
    const latest = await checkpoints.findLatest(electionId);
    expect(latest?.id).toBe(id);
    expect(latest?.upToSequence).toBe(1n);
  });

  it("unlinkability gate: EncryptedVote has no identity column", async (ctx) => {
    if (skipReason || !prisma) {
      return ctx.skip();
    }
    const columns = await prisma.$queryRawUnsafe<Array<{ column_name: string }>>(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'EncryptedVote'`,
    );
    const names = columns.map((c) => c.column_name);
    expect(names).not.toContain("voterId");
    expect(names).not.toContain("nationalIdHash");
    expect(names).not.toContain("ballotSessionId");
    // Sanity: the expected identity-free columns are present.
    expect(names.sort()).toEqual(
      ["ciphertext", "districtCode", "electionId", "id", "proof", "submittedAt", "voteToken"].sort(),
    );
  });
});
