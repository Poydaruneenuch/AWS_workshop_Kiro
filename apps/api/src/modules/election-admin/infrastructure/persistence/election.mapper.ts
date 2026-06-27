/**
 * election.mapper — pure translation between Prisma persistence rows and the
 * election-admin domain aggregates ({@link Election} + {@link Candidate} and
 * {@link PollSchedule}).
 *
 * This is the single place that knows both shapes; the
 * {@link PrismaElectionRepository} adapter delegates all mapping here so the
 * repository stays focused on IO/transaction concerns. Domain ↔ Prisma enum
 * values are identical strings (e.g. `"GOVERNOR"`), but we map explicitly so a
 * future divergence fails at compile time rather than silently.
 *
 * Rehydration (`toDomain*`) assumes the row was written through the domain and
 * therefore satisfies the domain invariants; if a row is corrupt the underlying
 * `*.create` factories return an error which we surface as a thrown Error
 * (programming/data-integrity fault, not a domain transition).
 */
import type {
  BallotType as PrismaBallotType,
  Candidate as CandidateRow,
  ElectionStatus as PrismaElectionStatus,
  Election as ElectionRow,
  Prisma,
  PollScheduleState as PrismaPollScheduleState,
  PollSchedule as PollScheduleRow,
} from "@prisma/client";

import type { Result } from "../../../../core/domain";
import type { AppError } from "../../../../core/domain";
import {
  BallotType,
  Candidate,
  CandidateRef,
  Election,
  ElectionStatus,
  PollSchedule,
  PollScheduleState,
} from "../../domain";

/** Unwraps a domain {@link Result}, throwing on error (used during rehydration). */
function rehydrateOrThrow<T>(result: Result<T, AppError>, context: string): T {
  if (result.isErr()) {
    const error = result.unwrapErr();
    throw new Error(`Failed to rehydrate ${context}: ${error.message}`);
  }
  return result.unwrap();
}

// --- Enum mapping (Prisma row value → domain enum) --------------------------

const BALLOT_TYPE_TO_DOMAIN: Readonly<Record<PrismaBallotType, BallotType>> = {
  GOVERNOR: BallotType.GOVERNOR,
  COUNCIL: BallotType.COUNCIL,
};

const ELECTION_STATUS_TO_DOMAIN: Readonly<Record<PrismaElectionStatus, ElectionStatus>> = {
  DRAFT: ElectionStatus.DRAFT,
  CONFIGURED: ElectionStatus.CONFIGURED,
  ACTIVE: ElectionStatus.ACTIVE,
  CLOSED: ElectionStatus.CLOSED,
};

const POLL_STATE_TO_DOMAIN: Readonly<Record<PrismaPollScheduleState, PollScheduleState>> = {
  SCHEDULED: PollScheduleState.SCHEDULED,
  OPEN: PollScheduleState.OPEN,
  PAUSED: PollScheduleState.PAUSED,
  CLOSED: PollScheduleState.CLOSED,
};

/** Domain enum → Prisma enum value (string-identical; cast is centralised here). */
function toPrismaBallotType(value: BallotType): PrismaBallotType {
  return value as unknown as PrismaBallotType;
}

/** Domain {@link ElectionStatus} → Prisma column value. */
export function toPrismaElectionStatus(value: ElectionStatus): PrismaElectionStatus {
  return value as unknown as PrismaElectionStatus;
}

/** Domain {@link PollScheduleState} → Prisma column value. */
export function toPrismaPollScheduleState(value: PollScheduleState): PrismaPollScheduleState {
  return value as unknown as PrismaPollScheduleState;
}

// --- Row → domain -----------------------------------------------------------

/** Rebuilds a domain {@link Candidate} from a persisted row. */
export function toDomainCandidate(row: CandidateRow): Candidate {
  const ref = rehydrateOrThrow(
    CandidateRef.create({
      ballotType: BALLOT_TYPE_TO_DOMAIN[row.ballotType],
      districtCode: row.districtCode,
      number: row.number,
    }),
    `CandidateRef(${row.id})`,
  );
  return rehydrateOrThrow(
    Candidate.create(row.id, ref, {
      name: row.name,
      party: row.party,
      photoUrl: row.photoUrl,
    }),
    `Candidate(${row.id})`,
  );
}

/** Rebuilds a domain {@link Election} aggregate from its row + candidate rows. */
export function toDomainElection(row: ElectionRow, candidateRows: readonly CandidateRow[]): Election {
  return Election.rehydrate({
    id: row.id,
    name: row.name,
    status: ELECTION_STATUS_TO_DOMAIN[row.status],
    candidates: candidateRows.map(toDomainCandidate),
    createdAt: row.createdAt,
  });
}

/** Rebuilds a domain {@link PollSchedule} aggregate from a persisted row. */
export function toDomainPollSchedule(row: PollScheduleRow): PollSchedule {
  return PollSchedule.from({
    id: row.id,
    electionId: row.electionId,
    openAt: row.openAt,
    closeAt: row.closeAt,
    state: POLL_STATE_TO_DOMAIN[row.state],
    pausedAt: row.pausedAt,
  });
}

// --- Domain → row (persistence input) ---------------------------------------

/** Full insert payload for an {@link Election} row (without relations). */
export function toElectionCreateInput(election: Election): Prisma.ElectionCreateInput {
  return {
    id: election.id,
    name: election.name,
    status: toPrismaElectionStatus(election.status),
    createdAt: election.createdAt,
  };
}

/** Mutable fields to persist when updating an existing {@link Election} row. */
export function toElectionUpdateInput(election: Election): Prisma.ElectionUpdateInput {
  return {
    name: election.name,
    status: toPrismaElectionStatus(election.status),
  };
}

/** `createMany` row payload for a {@link Candidate} within `electionId`. */
export function toCandidateCreateManyInput(
  electionId: string,
  candidate: Candidate,
): Prisma.CandidateCreateManyInput {
  return {
    id: candidate.id,
    electionId,
    ballotType: toPrismaBallotType(candidate.ballotType),
    districtCode: candidate.districtCode,
    number: candidate.number,
    name: candidate.name,
    party: candidate.party,
    photoUrl: candidate.photoUrl,
  };
}

/**
 * Full insert payload for a {@link PollSchedule} row. Uses the *unchecked*
 * create input so the `electionId` foreign key is set as a scalar (rather than
 * a nested relation connect) — matching how the schedule aggregate carries it.
 */
export function toPollScheduleCreateInput(schedule: PollSchedule): Prisma.PollScheduleUncheckedCreateInput {
  return {
    id: schedule.id,
    electionId: schedule.electionId,
    openAt: schedule.openAt,
    closeAt: schedule.closeAt,
    state: toPrismaPollScheduleState(schedule.state),
    pausedAt: schedule.pausedAt,
  };
}

/** Mutable fields to persist when updating an existing {@link PollSchedule}. */
export function toPollScheduleUpdateInput(schedule: PollSchedule): Prisma.PollScheduleUpdateInput {
  return {
    openAt: schedule.openAt,
    closeAt: schedule.closeAt,
    state: toPrismaPollScheduleState(schedule.state),
    pausedAt: schedule.pausedAt,
  };
}
