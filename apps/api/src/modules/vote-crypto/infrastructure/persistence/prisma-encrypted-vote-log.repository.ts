/**
 * PrismaEncryptedVoteLogRepository — infrastructure adapter implementing BOTH
 * the application {@link EncryptedVoteLogRepository} port (atomic vote + log
 * append, consumed by vote-crypto's use cases) AND the
 * provided-for-downstream {@link EncryptedVoteReaderPort} (identity-free reader
 * consumed by counting-results). One adapter, two ports — they share the same
 * underlying tables and mapper, so co-locating them avoids a second DB round of
 * wiring (components.md — Infrastructure).
 *
 * ATOMIC APPEND ({@link appendAtomic}) — the core guarantee (D3-7, P-VC2):
 * inside a single `prisma.$transaction`, a transaction-scoped PostgreSQL
 * advisory lock (`pg_advisory_xact_lock`) serializes sequence assignment across
 * concurrent appends so the global hash chain stays gap-free and correctly
 * linked. Under the lock we read the tail (max `sequence` + its `entryHash`, or
 * the genesis predecessor / sequence 0 when the log is empty), derive the next
 * {@link ImmutableLogEntry} from `vote.toLeafPayload()` + the tail's `entryHash`,
 * then insert BOTH the `EncryptedVote` row and the `ImmutableLogEntry` row.
 *
 * IDEMPOTENCY (insert-or-ignore on `unique(voteToken)`): a duplicate submission
 * (same `voteToken`) hits the unique constraint and raises Prisma `P2002`; we
 * catch it, roll back (so the sequence is NOT advanced twice), and return the
 * EXISTING entry with `inserted: false` (mirrors PrismaBallotSessionRepository).
 *
 * UNLINKABILITY (P-VC1): nothing here reads or writes an identity field — the
 * `EncryptedVote` table has none. Row ↔ domain translation is delegated to
 * `vote-crypto.mapper.ts`.
 */
import { Injectable } from "@nestjs/common";
import { randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";

import { PrismaService } from "../../../../core/infrastructure/persistence";
import type {
  AppendAtomicResult,
  EncryptedVoteLogRepository,
  EncryptedVoteReaderPort,
  EncryptedVoteReaderRecord,
} from "../../application/ports";
import type { EncryptedVote, ImmutableLogEntry } from "../../domain";
import { GENESIS_PREV_HEX, ImmutableLogChain } from "../../domain";

import {
  toDomainEncryptedVote,
  toDomainLogEntry,
  toEncryptedVoteCreateInput,
  toLogEntryCreateInput,
  toReaderRecord,
} from "./vote-crypto.mapper";

/** Prisma error code raised on a unique-constraint violation. */
const UNIQUE_VIOLATION = "P2002";

/**
 * Fixed key for the transaction-scoped advisory lock that serializes appends to
 * the single global encrypted-vote log chain (`0x766f7465` = "vote"). All
 * appenders contend on this one key so the tail read + insert is effectively
 * serialized without locking the whole table.
 */
const VOTE_LOG_LOCK_KEY = 0x766f7465n;

@Injectable()
export class PrismaEncryptedVoteLogRepository
  implements EncryptedVoteLogRepository, EncryptedVoteReaderPort
{
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Atomically appends `vote` and its chained {@link ImmutableLogEntry} in one
   * transaction (see class doc). Insert-or-ignore on `unique(voteToken)`: a
   * duplicate returns `{ inserted: false, entry }` with the pre-existing entry
   * and advances nothing.
   */
  async appendAtomic(vote: EncryptedVote): Promise<AppendAtomicResult> {
    const voteToken = vote.voteToken.value;
    try {
      const entry = await this.prisma.$transaction(async (tx) => {
        // Serialize sequence assignment across concurrent appends so the global
        // chain is gap-free and correctly linked. Released at COMMIT/ROLLBACK.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(${VOTE_LOG_LOCK_KEY})`;

        // Read the tail (max sequence + its entryHash), or genesis when empty.
        const tail = await tx.immutableLogEntry.findFirst({
          orderBy: { sequence: "desc" },
        });
        const nextSequence = tail ? tail.sequence + 1n : 1n;
        const prevHashHex = tail ? tail.entryHash : GENESIS_PREV_HEX;

        // Derive the next chained entry from the vote's canonical leaf payload.
        const nextEntry = ImmutableLogChain.append({
          sequence: nextSequence,
          prevEntryHashHex: prevHashHex,
          voteToken,
          payloadBytes: vote.toLeafPayload(),
          createdAt: vote.submittedAt,
        });

        // Insert BOTH rows; the unique(voteToken) constraint on either table
        // makes a duplicate submission fail closed (P2002 → rollback below).
        await tx.encryptedVote.create({
          data: toEncryptedVoteCreateInput(vote, randomUUID()),
        });
        await tx.immutableLogEntry.create({ data: toLogEntryCreateInput(nextEntry) });

        return nextEntry;
      });
      return { inserted: true, entry };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === UNIQUE_VIOLATION) {
        // A vote with this token already exists (duplicate / retry / race). The
        // transaction rolled back, so no sequence was consumed. Return the
        // authoritative existing entry without re-appending.
        const existing = await this.getEntryByVoteToken(voteToken);
        if (existing !== null) {
          return { inserted: false, entry: existing };
        }
      }
      throw error;
    }
  }

  /** Loads an encrypted vote by its opaque token, or `null` if absent. */
  async findByVoteToken(voteToken: string): Promise<EncryptedVote | null> {
    const row = await this.prisma.encryptedVote.findUnique({ where: { voteToken } });
    return row ? toDomainEncryptedVote(row) : null;
  }

  /**
   * All log entries for an election in ascending `sequence` order. The log table
   * has no `electionId` (it is one global chain), so the election's vote tokens
   * are resolved from `EncryptedVote` first, then their entries are loaded.
   */
  async listEntries(electionId: string): Promise<ImmutableLogEntry[]> {
    const tokens = await this.electionVoteTokens(electionId);
    if (tokens.length === 0) {
      return [];
    }
    const rows = await this.prisma.immutableLogEntry.findMany({
      where: { voteToken: { in: tokens } },
      orderBy: { sequence: "asc" },
    });
    return rows.map(toDomainLogEntry);
  }

  /** The log entry for a single `voteToken`, or `null` if absent. */
  async getEntryByVoteToken(voteToken: string): Promise<ImmutableLogEntry | null> {
    const row = await this.prisma.immutableLogEntry.findUnique({ where: { voteToken } });
    return row ? toDomainLogEntry(row) : null;
  }

  // --- EncryptedVoteReaderPort (provided to counting-results) ---------------

  /**
   * Lists every encrypted vote for an election as identity-free reader records
   * (ciphertext + proof + districtCode + voteToken only — no identity, P-VC1).
   */
  async listEncryptedVotes(electionId: string): Promise<EncryptedVoteReaderRecord[]> {
    const rows = await this.prisma.encryptedVote.findMany({
      where: { electionId },
      orderBy: { submittedAt: "asc" },
    });
    return rows.map(toReaderRecord);
  }

  /**
   * Current Merkle root (lowercase-hex) over the election's log leaf hashes, in
   * sequence order. Computed via the domain {@link ImmutableLogChain}.
   */
  async getMerkleRoot(electionId: string): Promise<string> {
    const entries = await this.listEntries(electionId);
    return ImmutableLogChain.merkleRoot(entries);
  }

  /** Resolves the set of vote tokens belonging to an election. */
  private async electionVoteTokens(electionId: string): Promise<string[]> {
    const votes = await this.prisma.encryptedVote.findMany({
      where: { electionId },
      select: { voteToken: true },
    });
    return votes.map((v) => v.voteToken);
  }
}
