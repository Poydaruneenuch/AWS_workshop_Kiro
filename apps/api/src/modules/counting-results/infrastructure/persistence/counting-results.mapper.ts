/**
 * counting-results.mapper — pure translation between Prisma persistence rows and
 * the counting-results domain types ({@link TallySession} aggregate, the
 * {@link TallyResult} / {@link DistrictResult} / {@link KeyShareSubmission}
 * entities) plus the provided {@link PublishedResultsView} projection.
 *
 * This is the single place that knows both shapes; the Prisma repository
 * adapters delegate all mapping here so they stay focused on IO / transaction
 * concerns (mirrors vote-crypto's `vote-crypto.mapper.ts` convention).
 *
 * Curve points / DLEQ proofs are serialized at this infrastructure edge:
 * partial-decryption points are stored as compressed hex and DLEQ proofs as
 * their JSON (decimal-string scalar) form; per-candidate totals are stored as
 * plain `candidateId → integer` JSON maps.
 *
 * Rehydration (`toDomain*`) assumes the row was written through the domain and
 * therefore satisfies the domain invariants; a corrupt row surfaces as a thrown
 * Error (a programming / data-integrity fault, not a domain transition).
 *
 * Infrastructure layer — Prisma / `@election/crypto` IO-free imports are allowed
 * here; the domain / application layers never import this file.
 */
import {
  Dleq,
  pointFromHex,
  pointToHex,
  type DleqProofJson,
  type PartialDecryption,
} from "@election/crypto";
import type {
  DistrictResult as DistrictResultRow,
  KeyShareSubmission as KeyShareSubmissionRow,
  Prisma,
  TallyResult as TallyResultRow,
  TallySession as TallySessionRow,
} from "@prisma/client";

import type { AppError, Result } from "../../../../core/domain";
import {
  DistrictResult,
  KeyShareSubmission,
  TallyResult,
  TallySession,
  TallySessionState,
  Threshold,
  TrusteeId,
  VerificationProof,
  VoteCount,
  type TrusteeProofRecord,
} from "../../domain";
import type {
  DistrictResultView,
  PublishedResultsView,
  ResultCandidateView,
} from "../../application/ports";

/** Unwraps a domain {@link Result}, throwing on error (used during rehydration). */
function rehydrateOrThrow<T>(result: Result<T, AppError>, context: string): T {
  if (result.isErr()) {
    throw new Error(`Failed to rehydrate ${context}: ${result.unwrapErr().message}`);
  }
  return result.unwrap();
}

// --- TallySession -----------------------------------------------------------

/** Rebuilds a domain {@link TallySession} aggregate from a persisted row. */
export function toDomainSession(row: TallySessionRow): TallySession {
  const threshold = rehydrateOrThrow(
    Threshold.create(row.threshold, row.trusteeCount),
    `TallySession.threshold(${row.id})`,
  );
  return TallySession.rehydrate({
    id: row.id,
    electionId: row.electionId,
    threshold,
    state: row.state as TallySessionState,
    createdAt: row.createdAt,
    merkleRoot: row.merkleRoot,
    decryptedAt: row.decryptedAt,
    publishedAt: row.publishedAt,
  });
}

/** Full insert payload for a {@link TallySession} row (the lifecycle row). */
export function toSessionCreateInput(session: TallySession): Prisma.TallySessionUncheckedCreateInput {
  return {
    id: session.id,
    electionId: session.electionId,
    state: session.state,
    threshold: session.threshold.k,
    trusteeCount: session.threshold.n,
    merkleRoot: session.merkleRoot,
    createdAt: session.createdAt,
    decryptedAt: session.decryptedAt,
    publishedAt: session.publishedAt,
  };
}

/** Mutable fields of a {@link TallySession} row (the lifecycle transitions). */
export function toSessionUpdateInput(session: TallySession): Prisma.TallySessionUncheckedUpdateInput {
  return {
    state: session.state,
    threshold: session.threshold.k,
    trusteeCount: session.threshold.n,
    merkleRoot: session.merkleRoot,
    decryptedAt: session.decryptedAt,
    publishedAt: session.publishedAt,
  };
}

// --- KeyShareSubmission -----------------------------------------------------

/** Serialized shape of one partial decryption in the `partialPayload` column. */
interface PartialJson {
  readonly index: number;
  /** The partial decryption point `partial = s_index·c1` (compressed hex). */
  readonly partial: string;
  /** The DLEQ proof (decimal-string scalars). */
  readonly proof: DleqProofJson;
}

/** Serialized shape of the `partialPayload` JSON column. */
interface PartialPayloadJson {
  readonly partials: readonly PartialJson[];
}

/** Serializes the in-memory partial decryptions for the `partialPayload` column. */
export function serializePartials(
  partials: readonly PartialDecryption[],
): PartialPayloadJson {
  return {
    partials: partials.map((p) => ({
      index: p.index,
      partial: pointToHex(p.partial),
      proof: Dleq.proofToJson(p.proof),
    })),
  };
}

/** Parses the `partialPayload` JSON column back into in-memory partials. */
export function deserializePartials(value: Prisma.JsonValue): PartialDecryption[] {
  const payload = value as unknown as PartialPayloadJson;
  if (payload === null || !Array.isArray(payload.partials)) {
    throw new Error("KeyShareSubmission.partialPayload is malformed (missing partials[])");
  }
  return payload.partials.map((p) => ({
    index: p.index,
    partial: pointFromHex(p.partial),
    proof: Dleq.proofFromJson(p.proof),
  }));
}

/** Rebuilds a domain {@link KeyShareSubmission} entity from a persisted row. */
export function toDomainKeyShareSubmission(row: KeyShareSubmissionRow): KeyShareSubmission {
  const trusteeId = rehydrateOrThrow(
    TrusteeId.create(row.trusteeId),
    `KeyShareSubmission.trusteeId(${row.id})`,
  );
  return KeyShareSubmission.rehydrate({
    electionId: row.electionId,
    trusteeId,
    partials: deserializePartials(row.partialPayload),
    submittedAt: row.submittedAt,
  });
}

/** Full insert payload for a {@link KeyShareSubmission} row (a fresh PK is generated). */
export function toKeyShareCreateInput(
  submission: KeyShareSubmission,
  id: string,
): Prisma.KeyShareSubmissionUncheckedCreateInput {
  return {
    id,
    electionId: submission.electionId,
    trusteeId: submission.trusteeId.value,
    partialPayload: serializePartials(submission.partials) as unknown as Prisma.InputJsonValue,
    submittedAt: submission.submittedAt,
  };
}

// --- TallyResult / DistrictResult -------------------------------------------

/** Serializes a per-candidate `VoteCount` map into a plain `candidateId → int` map. */
export function serializeCounts(
  counts: ReadonlyMap<string, VoteCount>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [candidateId, count] of counts) {
    out[candidateId] = count.value;
  }
  return out;
}

/** Parses a `candidateId → int` JSON map back into a `VoteCount` map. */
function deserializeCounts(value: Prisma.JsonValue, context: string): Map<string, VoteCount> {
  const record = value as unknown as Record<string, number>;
  if (record === null || typeof record !== "object" || Array.isArray(record)) {
    throw new Error(`${context} is malformed (expected a candidateId → integer map)`);
  }
  const out = new Map<string, VoteCount>();
  for (const [candidateId, raw] of Object.entries(record)) {
    out.set(candidateId, rehydrateOrThrow(VoteCount.create(raw), `${context}[${candidateId}]`));
  }
  return out;
}

/** Full insert payload for a {@link TallyResult} row. */
export function toTallyResultCreateInput(
  result: TallyResult,
  id: string,
): Prisma.TallyResultUncheckedCreateInput {
  return {
    id,
    electionId: result.electionId,
    governorCounts: serializeCounts(result.governorCounts) as unknown as Prisma.InputJsonValue,
    turnout: result.turnout.value,
    noVoteGovernor: result.noVoteGovernor.value,
    transcript: result.transcript.toJSON() as unknown as Prisma.InputJsonValue,
  };
}

/** Full insert payload for a {@link DistrictResult} row. */
export function toDistrictResultCreateInput(
  result: DistrictResult,
  id: string,
): Prisma.DistrictResultUncheckedCreateInput {
  return {
    id,
    electionId: result.electionId,
    districtCode: result.districtCode,
    councilCounts: serializeCounts(result.councilCounts) as unknown as Prisma.InputJsonValue,
    noVoteCouncil: result.noVoteCouncil.value,
  };
}

/** Rebuilds a domain {@link TallyResult} entity from a persisted row. */
export function toDomainTallyResult(row: TallyResultRow): TallyResult {
  const transcriptJson = row.transcript as unknown as {
    merkleRoot: string;
    partialProofs: TrusteeProofRecord[];
    metadata?: Record<string, unknown>;
  };
  const transcript = rehydrateOrThrow(
    VerificationProof.create({
      merkleRoot: transcriptJson.merkleRoot,
      partialProofs: transcriptJson.partialProofs ?? [],
      metadata: transcriptJson.metadata,
    }),
    `TallyResult.transcript(${row.id})`,
  );
  return TallyResult.rehydrate({
    electionId: row.electionId,
    governorCounts: deserializeCounts(row.governorCounts, `TallyResult.governorCounts(${row.id})`),
    turnout: rehydrateOrThrow(VoteCount.create(row.turnout), `TallyResult.turnout(${row.id})`),
    noVoteGovernor: rehydrateOrThrow(
      VoteCount.create(row.noVoteGovernor),
      `TallyResult.noVoteGovernor(${row.id})`,
    ),
    transcript,
  });
}

/** Rebuilds a domain {@link DistrictResult} entity from a persisted row. */
export function toDomainDistrictResult(row: DistrictResultRow): DistrictResult {
  return DistrictResult.rehydrate({
    electionId: row.electionId,
    districtCode: row.districtCode,
    councilCounts: deserializeCounts(row.councilCounts, `DistrictResult.councilCounts(${row.id})`),
    noVoteCouncil: rehydrateOrThrow(
      VoteCount.create(row.noVoteCouncil),
      `DistrictResult.noVoteCouncil(${row.id})`,
    ),
  });
}

/**
 * Builds the identity-free {@link PublishedResultsView} from the persisted
 * result rows + the (published) session. Per-candidate totals are projected as
 * opaque `candidateId` + `count` — the optional `number` / `name` enrichment is
 * left to a higher layer (election-admin candidate list).
 */
export function toPublishedResultsView(
  session: TallySession,
  tallyRow: TallyResultRow,
  districtRows: readonly DistrictResultRow[],
): PublishedResultsView {
  const governorCounts = deserializeCounts(
    tallyRow.governorCounts,
    `TallyResult.governorCounts(${tallyRow.id})`,
  );
  const transcriptJson = tallyRow.transcript as unknown as { merkleRoot?: string };

  const governorCandidates: ResultCandidateView[] = [...governorCounts.entries()].map(
    ([candidateId, count]) => ({ candidateId, count: count.value }),
  );

  const districts: DistrictResultView[] = districtRows.map((row) => {
    const councilCounts = deserializeCounts(
      row.councilCounts,
      `DistrictResult.councilCounts(${row.id})`,
    );
    return {
      districtCode: row.districtCode,
      candidates: [...councilCounts.entries()].map(([candidateId, count]) => ({
        candidateId,
        count: count.value,
      })),
      noVote: row.noVoteCouncil,
    };
  });

  const publishedAt = session.publishedAt;
  return {
    electionId: session.electionId,
    governor: {
      candidates: governorCandidates,
      noVote: tallyRow.noVoteGovernor,
      turnout: tallyRow.turnout,
    },
    districts,
    verification: { merkleRoot: transcriptJson.merkleRoot ?? "" },
    ...(publishedAt === null ? {} : { publishedAt: publishedAt.toISOString() }),
  };
}
