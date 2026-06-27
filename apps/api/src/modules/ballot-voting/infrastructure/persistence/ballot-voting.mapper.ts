/**
 * ballot-voting.mapper — pure translation between Prisma persistence rows and
 * the ballot-voting domain / port types ({@link BallotSession} aggregate,
 * {@link VotingReceipt} entity, and the transient {@link SealedBallot} port DTO).
 *
 * This is the single place that knows both shapes; the Prisma repository
 * adapters delegate all mapping here so each adapter stays focused on IO /
 * transaction concerns (mirrors voter-registration's mapper convention exactly).
 * Domain ↔ Prisma enum values are identical strings (`"DRAFT"`, `"CONFIRMED"`),
 * but we map explicitly so a future divergence fails at compile time.
 *
 * Two structural notes, both faithful to data-model.md:
 *   - `seatCount` is NOT a BallotSession column — it lives on the related
 *     District. Rehydration therefore reads it from the joined `district` row.
 *   - A BallotSession persists no ballot content (secrecy): the selection is
 *     rehydrated empty, and `receiptRef` is taken from the joined VotingReceipt
 *     when present.
 *   - SealedBallot's routing context + choices are stored in the `payload` JSON
 *     column (the row keeps only `ballotSessionId` + `createdAt` as columns);
 *     `createdAt` mirrors the port-level `sealedAt`.
 *
 * Rehydration (`toDomain*`) assumes the row was written through the domain and
 * therefore satisfies the domain invariants; if a row is corrupt the underlying
 * factory returns an error which we surface as a thrown Error (a
 * programming/data-integrity fault, not a domain transition).
 *
 * Infrastructure layer — Prisma imports are allowed here; the domain /
 * application layers never import this file.
 */
import { randomUUID } from "node:crypto";

import type {
  BallotSession as BallotSessionRow,
  BallotSessionStatus as PrismaBallotSessionStatus,
  District as DistrictRow,
  Prisma,
  SealedBallot as SealedBallotRow,
  VotingReceipt as VotingReceiptRow,
} from "@prisma/client";

import type { AppError, Result } from "../../../../core/domain";
import type { BallotChoice, SealedBallot } from "../../application/ports";
import {
  BallotSession,
  BallotSessionStatus,
  TrackingIdentifier,
  VotingReceipt,
} from "../../domain";

/** Unwraps a domain {@link Result}, throwing on error (used during rehydration). */
function rehydrateOrThrow<T>(result: Result<T, AppError>, context: string): T {
  if (result.isErr()) {
    const error = result.unwrapErr();
    throw new Error(`Failed to rehydrate ${context}: ${error.message}`);
  }
  return result.unwrap();
}

// --- Enum mapping -----------------------------------------------------------

const BALLOT_SESSION_STATUS_TO_DOMAIN: Readonly<
  Record<PrismaBallotSessionStatus, BallotSessionStatus>
> = {
  DRAFT: BallotSessionStatus.DRAFT,
  CONFIRMED: BallotSessionStatus.CONFIRMED,
};

/** Domain {@link BallotSessionStatus} → Prisma column value (string-identical). */
function toPrismaBallotSessionStatus(value: BallotSessionStatus): PrismaBallotSessionStatus {
  return value as unknown as PrismaBallotSessionStatus;
}

// --- BallotSession ----------------------------------------------------------

/**
 * A BallotSession row joined with the data needed to rehydrate the aggregate:
 * the related District (for `seatCount`) and the optional VotingReceipt (for
 * `receiptRef`).
 */
export type BallotSessionRowWithRelations = BallotSessionRow & {
  readonly district: Pick<DistrictRow, "seatCount">;
  readonly receipt: Pick<VotingReceiptRow, "trackingId"> | null;
};

/**
 * Rebuilds a domain {@link BallotSession} aggregate from a persisted row. The
 * district join supplies `seatCount` (not a session column); the optional
 * receipt join supplies the opaque `receiptRef` for a CONFIRMED session. No
 * ballot content is persisted, so the selection rehydrates empty (secrecy).
 */
export function toDomainBallotSession(row: BallotSessionRowWithRelations): BallotSession {
  const receiptRef =
    row.receipt === null
      ? null
      : rehydrateOrThrow(
          TrackingIdentifier.create(row.receipt.trackingId),
          `BallotSession.receiptRef(${row.id})`,
        );
  return BallotSession.rehydrate({
    id: row.id,
    voterId: row.voterId,
    electionId: row.electionId,
    districtCode: row.districtCode,
    seatCount: row.district.seatCount,
    status: BALLOT_SESSION_STATUS_TO_DOMAIN[row.status],
    createdAt: row.createdAt,
    confirmedAt: row.confirmedAt,
    receiptRef,
  });
}

/**
 * Full insert payload for a {@link BallotSession} row. Uses the *unchecked*
 * create input so `voterId` / `districtCode` foreign keys are set as scalars
 * (matching how the aggregate carries them) rather than nested relation connects.
 */
export function toBallotSessionCreateInput(
  session: BallotSession,
): Prisma.BallotSessionUncheckedCreateInput {
  return {
    id: session.id,
    voterId: session.voterId,
    electionId: session.electionId,
    districtCode: session.districtCode,
    status: toPrismaBallotSessionStatus(session.status),
    createdAt: session.createdAt,
    confirmedAt: session.confirmedAt,
  };
}

/**
 * Mutable fields to persist when saving a state transition on an existing
 * {@link BallotSession} (DRAFT → CONFIRMED). Identity, voter, election, district
 * and createdAt are immutable.
 */
export function toBallotSessionUpdateInput(
  session: BallotSession,
): Prisma.BallotSessionUpdateInput {
  return {
    status: toPrismaBallotSessionStatus(session.status),
    confirmedAt: session.confirmedAt,
  };
}

// --- VotingReceipt ----------------------------------------------------------

/** Rebuilds a domain {@link VotingReceipt} entity from a persisted row. */
export function toDomainVotingReceipt(row: VotingReceiptRow): VotingReceipt {
  const trackingId = rehydrateOrThrow(
    TrackingIdentifier.create(row.trackingId),
    `VotingReceipt.trackingId(${row.id})`,
  );
  return VotingReceipt.rehydrate({
    ballotSessionId: row.ballotSessionId,
    trackingId,
    confirmedAt: row.confirmedAt,
  });
}

/**
 * Full insert payload for a {@link VotingReceipt} row. The domain entity's
 * identity IS the `ballotSessionId` (1:1), so a fresh row PK is generated here.
 * SECRECY (P-BV3): only the opaque tracking id + confirmation instant are
 * persisted — never any ballot content.
 */
export function toVotingReceiptCreateInput(
  receipt: VotingReceipt,
): Prisma.VotingReceiptUncheckedCreateInput {
  return {
    id: randomUUID(),
    ballotSessionId: receipt.ballotSessionId,
    trackingId: receipt.trackingId.value,
    confirmedAt: receipt.confirmedAt,
  };
}

// --- SealedBallot (transient port DTO) --------------------------------------

/** Shape of the SealedBallot `payload` JSON column (routing context + choices). */
interface SealedBallotPayload {
  readonly electionId: string;
  readonly districtCode: string;
  readonly choices: readonly BallotChoice[];
  readonly sealedAt: string;
}

/** Rebuilds the transient {@link SealedBallot} port DTO from a persisted row. */
export function toDomainSealedBallot(row: SealedBallotRow): SealedBallot {
  const payload = row.payload as unknown as SealedBallotPayload;
  return {
    ballotSessionId: row.ballotSessionId,
    electionId: payload.electionId,
    districtCode: payload.districtCode,
    choices: payload.choices,
    sealedAt: payload.sealedAt,
  };
}

/**
 * Full create payload for a {@link SealedBallot} row. The routing context +
 * choices are packed into the `payload` JSON column; `createdAt` mirrors the
 * port-level `sealedAt`. A fresh row PK is generated (the natural key is the
 * unique `ballotSessionId`).
 */
export function toSealedBallotCreateInput(sealed: SealedBallot): Prisma.SealedBallotUncheckedCreateInput {
  const payload: SealedBallotPayload = {
    electionId: sealed.electionId,
    districtCode: sealed.districtCode,
    choices: sealed.choices,
    sealedAt: sealed.sealedAt,
  };
  return {
    id: randomUUID(),
    ballotSessionId: sealed.ballotSessionId,
    payload: payload as unknown as Prisma.InputJsonValue,
    createdAt: new Date(sealed.sealedAt),
  };
}
