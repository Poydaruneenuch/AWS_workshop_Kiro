/**
 * PrismaBallotSessionRepository — infrastructure adapter implementing the
 * application {@link BallotSessionRepository} port on top of Prisma
 * (components.md — Infrastructure).
 *
 * The `unique(voterId, electionId)` constraint is the source of truth for the
 * one-session-per-voter invariant (D3-8, correctness.md P-BV2 / one person, one
 * online ballot): {@link insertIfAbsent} is an idempotent insert-or-ignore on
 * that key, so concurrent / retried "load ballot" calls can never create a
 * second session.
 *
 * Insert-or-ignore is implemented by attempting the insert and catching the
 * unique-violation (Prisma `P2002`) — on conflict the pre-existing row is loaded
 * and returned with `inserted: false`. This is concurrency-safe: exactly one of
 * N racing inserts wins at the database, the rest fall through to the read. Row
 * ↔ domain translation is delegated to `ballot-voting.mapper.ts` (the District
 * join supplies `seatCount`; the optional VotingReceipt join supplies the
 * opaque `receiptRef`).
 */
import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { PrismaService } from "../../../../core/infrastructure/persistence";
import type { BallotSessionInsertResult, BallotSessionRepository } from "../../application/ports";
import type { BallotSession } from "../../domain";

import {
  toBallotSessionCreateInput,
  toBallotSessionUpdateInput,
  toDomainBallotSession,
} from "./ballot-voting.mapper";

/** Prisma error code raised on a unique-constraint violation. */
const UNIQUE_VIOLATION = "P2002";

/** Eager-load the relations the mapper needs to rehydrate the aggregate. */
const WITH_RELATIONS = {
  district: { select: { seatCount: true } },
  receipt: { select: { trackingId: true } },
} as const;

@Injectable()
export class PrismaBallotSessionRepository implements BallotSessionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Idempotent insert-or-ignore keyed by `unique(voterId, electionId)`. Inserts
   * `session` when absent (`inserted: true`); on a unique violation it leaves the
   * existing row untouched and returns it (`inserted: false`). Never raises a
   * duplicate-key error to the caller — it is the one-session-per-voter
   * boundary that anchors P-BV2.
   */
  async insertIfAbsent(session: BallotSession): Promise<BallotSessionInsertResult> {
    try {
      await this.prisma.ballotSession.create({ data: toBallotSessionCreateInput(session) });
      const current = await this.requireByVoterAndElection(session.voterId, session.electionId);
      return { inserted: true, current };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === UNIQUE_VIOLATION) {
        // A session already exists for (voterId, electionId) — or a racing
        // writer won. Honour the persisted authoritative row.
        const existing = await this.findByVoterAndElection(session.voterId, session.electionId);
        if (existing !== null) {
          return { inserted: false, current: existing };
        }
      }
      throw error;
    }
  }

  /**
   * Loads the session for `(voterId, electionId)`, or `null` when the voter has
   * no session for that election. Backed by the `unique(voterId, electionId)`
   * index.
   */
  async findByVoterAndElection(
    voterId: string,
    electionId: string,
  ): Promise<BallotSession | null> {
    const row = await this.prisma.ballotSession.findUnique({
      where: { voterId_electionId: { voterId, electionId } },
      include: WITH_RELATIONS,
    });
    return row ? toDomainBallotSession(row) : null;
  }

  /**
   * Persists a state transition on an existing session (DRAFT → CONFIRMED).
   * Updates only the mutable fields (status, confirmedAt); identity and
   * immutable columns are left untouched.
   */
  async save(session: BallotSession): Promise<void> {
    await this.prisma.ballotSession.update({
      where: { id: session.id },
      data: toBallotSessionUpdateInput(session),
    });
  }

  /** Loads `(voterId, electionId)` or throws — used right after a known insert. */
  private async requireByVoterAndElection(
    voterId: string,
    electionId: string,
  ): Promise<BallotSession> {
    const session = await this.findByVoterAndElection(voterId, electionId);
    if (session === null) {
      throw new Error(
        `BallotSession missing immediately after insert for (${voterId}, ${electionId})`,
      );
    }
    return session;
  }
}
