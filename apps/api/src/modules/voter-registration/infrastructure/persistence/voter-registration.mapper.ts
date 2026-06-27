/**
 * voter-registration.mapper — pure translation between Prisma persistence rows
 * and the voter-registration domain types ({@link OnlineRegistration},
 * {@link VoteCastStatus} aggregates, the {@link RegistrationWindow} value object
 * and the shared-kernel {@link VoterRef}).
 *
 * This is the single place that knows both shapes; the Prisma repository
 * adapters delegate all mapping here so each adapter stays focused on IO /
 * transaction concerns (matching the election-admin convention). Domain ↔ Prisma
 * enum values are identical strings (e.g. `"REGISTERED"`, `"ONLINE"`,
 * `"CONFIRMED"`), but we map explicitly so a future divergence fails at compile
 * time rather than silently.
 *
 * Rehydration (`toDomain*`) assumes the row was written through the domain and
 * therefore satisfies the domain invariants; if a row is corrupt the underlying
 * factory returns an error which we surface as a thrown Error (a
 * programming/data-integrity fault, not a domain transition).
 *
 * Infrastructure layer — Prisma imports are allowed here; the domain /
 * application layers never import this file.
 */
import type {
  OnlineRegistration as OnlineRegistrationRow,
  Prisma,
  RegistrationStatus as PrismaRegistrationStatus,
  RegistrationWindow as RegistrationWindowRow,
  VoteCastState as PrismaVoteCastState,
  VoteCastStatus as VoteCastStatusRow,
  VoteChannel as PrismaVoteChannel,
  Voter as VoterRow,
} from "@prisma/client";
import { assertDistrictCode, type VoterRef } from "@election/shared-types";

import type { AppError, Result } from "../../../../core/domain";
import {
  DistrictCode,
  OnlineRegistration,
  RegistrationStatus,
  RegistrationWindow,
  VoteCastState,
  VoteCastStatus,
  VoteChannel,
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

const REGISTRATION_STATUS_TO_DOMAIN: Readonly<Record<PrismaRegistrationStatus, RegistrationStatus>> = {
  REGISTERED: RegistrationStatus.REGISTERED,
};

const VOTE_CHANNEL_TO_DOMAIN: Readonly<Record<PrismaVoteChannel, VoteChannel>> = {
  ONLINE: VoteChannel.ONLINE,
  BOOTH: VoteChannel.BOOTH,
};

const VOTE_CAST_STATE_TO_DOMAIN: Readonly<Record<PrismaVoteCastState, VoteCastState>> = {
  PENDING_RECONCILIATION: VoteCastState.PENDING_RECONCILIATION,
  CONFIRMED: VoteCastState.CONFIRMED,
  RECONCILED: VoteCastState.RECONCILED,
  DUPLICATE_DETECTED: VoteCastState.DUPLICATE_DETECTED,
};

/** Domain {@link RegistrationStatus} → Prisma column value (string-identical). */
function toPrismaRegistrationStatus(value: RegistrationStatus): PrismaRegistrationStatus {
  return value as unknown as PrismaRegistrationStatus;
}

/** Domain {@link VoteChannel} → Prisma column value (string-identical). */
function toPrismaVoteChannel(value: VoteChannel): PrismaVoteChannel {
  return value as unknown as PrismaVoteChannel;
}

/** Domain {@link VoteCastState} → Prisma column value (string-identical). */
function toPrismaVoteCastState(value: VoteCastState): PrismaVoteCastState {
  return value as unknown as PrismaVoteCastState;
}

// --- Voter (shared kernel) --------------------------------------------------

/** Builds a privacy-preserving {@link VoterRef} from a persisted Voter row. */
export function toVoterRef(row: VoterRow): VoterRef {
  return {
    voterId: row.id,
    districtCode: assertDistrictCode(row.districtCode),
  };
}

// --- OnlineRegistration -----------------------------------------------------

/** Rebuilds a domain {@link OnlineRegistration} aggregate from a persisted row. */
export function toDomainOnlineRegistration(row: OnlineRegistrationRow): OnlineRegistration {
  const districtCode = rehydrateOrThrow(
    DistrictCode.create(row.districtCode),
    `OnlineRegistration.districtCode(${row.id})`,
  );
  return OnlineRegistration.rehydrate({
    id: row.id,
    voterId: row.voterId,
    electionId: row.electionId,
    status: REGISTRATION_STATUS_TO_DOMAIN[row.status],
    districtCode,
    confirmationRef: row.confirmationRef,
    registeredAt: row.registeredAt,
  });
}

/**
 * Full insert payload for an {@link OnlineRegistration} row. Uses the *unchecked*
 * create input so `voterId` / `districtCode` foreign keys are set as scalars
 * (matching how the aggregate carries them) rather than nested relation connects.
 */
export function toOnlineRegistrationCreateInput(
  registration: OnlineRegistration,
): Prisma.OnlineRegistrationUncheckedCreateInput {
  return {
    id: registration.id,
    voterId: registration.voterId,
    electionId: registration.electionId,
    status: toPrismaRegistrationStatus(registration.status),
    districtCode: registration.districtCode.value,
    confirmationRef: registration.confirmationRef,
    registeredAt: registration.registeredAt,
  };
}

// --- VoteCastStatus ---------------------------------------------------------

/** Rebuilds a domain {@link VoteCastStatus} aggregate from a persisted row. */
export function toDomainVoteCastStatus(row: VoteCastStatusRow): VoteCastStatus {
  return VoteCastStatus.rehydrate({
    id: row.id,
    voterId: row.voterId,
    electionId: row.electionId,
    channel: VOTE_CHANNEL_TO_DOMAIN[row.channel],
    state: VOTE_CAST_STATE_TO_DOMAIN[row.state],
    voteToken: row.voteToken,
    recordedAt: row.recordedAt,
    reconciledAt: row.reconciledAt,
  });
}

/**
 * Full insert payload for a {@link VoteCastStatus} row. Uses the *unchecked*
 * create input so `voterId` is set as a scalar foreign key.
 */
export function toVoteCastCreateInput(status: VoteCastStatus): Prisma.VoteCastStatusUncheckedCreateInput {
  return {
    id: status.id,
    voterId: status.voterId,
    electionId: status.electionId,
    channel: toPrismaVoteChannel(status.channel),
    state: toPrismaVoteCastState(status.state),
    voteToken: status.voteToken,
    recordedAt: status.recordedAt,
    reconciledAt: status.reconciledAt,
  };
}

/**
 * Mutable fields to persist when saving a state transition on an existing
 * {@link VoteCastStatus} (PENDING → RECONCILED / DUPLICATE_DETECTED). The
 * identity, voter, election, channel and recordedAt are immutable.
 */
export function toVoteCastUpdateInput(status: VoteCastStatus): Prisma.VoteCastStatusUpdateInput {
  return {
    state: toPrismaVoteCastState(status.state),
    reconciledAt: status.reconciledAt,
  };
}

// --- RegistrationWindow -----------------------------------------------------

/** Rebuilds a domain {@link RegistrationWindow} value object from a persisted row. */
export function toDomainRegistrationWindow(row: RegistrationWindowRow): RegistrationWindow {
  return rehydrateOrThrow(
    RegistrationWindow.create(row.opensAt, row.closesAt),
    `RegistrationWindow(${row.electionId})`,
  );
}
