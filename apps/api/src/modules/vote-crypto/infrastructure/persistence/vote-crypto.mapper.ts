/**
 * vote-crypto.mapper — pure translation between Prisma persistence rows and the
 * vote-crypto domain types ({@link EncryptedVote} aggregate, {@link
 * ImmutableLogEntry} entity) plus the provided-for-downstream
 * {@link EncryptedVoteReaderRecord} projection.
 *
 * This is the single place that knows both shapes; the Prisma repository adapter
 * delegates all mapping here so the adapter stays focused on IO / transaction
 * concerns (mirrors ballot-voting's mapper convention).
 *
 * UNLINKABILITY (P-VC1): the `EncryptedVote` row carries NO identity column, so
 * there is nothing identity-bearing to map. The `ciphertext` / `proof` JSON
 * columns are parsed back into the `EncryptedBallot` / `BallotProof` value
 * objects (shape-validated by their factories).
 *
 * Rehydration (`toDomain*`) assumes the row was written through the domain and
 * therefore satisfies the domain invariants; a corrupt row surfaces as a thrown
 * Error (a programming / data-integrity fault, not a domain transition).
 *
 * Infrastructure layer — Prisma imports are allowed here; the domain /
 * application layers never import this file.
 */
import type { CiphertextHex, DisjunctiveProofJson } from "@election/crypto";
import type {
  EncryptedVote as EncryptedVoteRow,
  ImmutableLogEntry as ImmutableLogEntryRow,
  Prisma,
} from "@prisma/client";

import type { AppError, Result } from "../../../../core/domain";
import type { EncryptedVoteReaderRecord } from "../../application/ports";
import {
  BallotProof,
  EncryptedBallot,
  EncryptedVote,
  ImmutableLogEntry,
  VoteToken,
} from "../../domain";

/** Unwraps a domain {@link Result}, throwing on error (used during rehydration). */
function rehydrateOrThrow<T>(result: Result<T, AppError>, context: string): T {
  if (result.isErr()) {
    const error = result.unwrapErr();
    throw new Error(`Failed to rehydrate ${context}: ${error.message}`);
  }
  return result.unwrap();
}

/** Serialized shape of the `ciphertext` JSON column. */
interface CiphertextJson {
  readonly governor: CiphertextHex | CiphertextHex[];
  readonly council: CiphertextHex[];
}

/** Serialized shape of the `proof` JSON column. */
interface ProofJson {
  readonly governor: DisjunctiveProofJson | DisjunctiveProofJson[];
  readonly council: DisjunctiveProofJson[];
}

/** Normalizes a single-or-array governor ciphertext into an indicator-vector array. */
function governorCiphertextVector(governor: CiphertextHex | readonly CiphertextHex[]): CiphertextHex[] {
  return Array.isArray(governor) ? [...governor] : [governor as CiphertextHex];
}

/** Normalizes a single-or-array governor proof into an array aligned with the vector. */
function governorProofVector(
  governor: DisjunctiveProofJson | readonly DisjunctiveProofJson[],
): DisjunctiveProofJson[] {
  return Array.isArray(governor) ? [...governor] : [governor as DisjunctiveProofJson];
}

/** Parses + shape-validates the `ciphertext` JSON column into a value object. */
function toEncryptedBallot(value: Prisma.JsonValue, context: string): EncryptedBallot {
  const json = value as unknown as CiphertextJson;
  return rehydrateOrThrow(
    EncryptedBallot.create({ governor: json.governor, council: json.council }),
    `${context}.ciphertext`,
  );
}

/** Parses + shape-validates the `proof` JSON column into a value object. */
function toBallotProof(value: Prisma.JsonValue, context: string): BallotProof {
  const json = value as unknown as ProofJson;
  return rehydrateOrThrow(
    BallotProof.create({ governor: json.governor, council: json.council }),
    `${context}.proof`,
  );
}

// --- EncryptedVote ----------------------------------------------------------

/** Rebuilds a domain {@link EncryptedVote} aggregate from a persisted row. */
export function toDomainEncryptedVote(row: EncryptedVoteRow): EncryptedVote {
  const voteToken = rehydrateOrThrow(
    VoteToken.create(row.voteToken),
    `EncryptedVote.voteToken(${row.id})`,
  );
  return EncryptedVote.rehydrate({
    voteToken,
    electionId: row.electionId,
    districtCode: row.districtCode,
    ciphertext: toEncryptedBallot(row.ciphertext, `EncryptedVote(${row.id})`),
    proof: toBallotProof(row.proof, `EncryptedVote(${row.id})`),
    submittedAt: row.submittedAt,
  });
}

/**
 * Full insert payload for an {@link EncryptedVote} row. A fresh row PK is
 * generated; the natural key is the unique `voteToken`. The serialized
 * ciphertext / proof are stored in their JSON columns. NO identity field exists
 * to populate (P-VC1).
 */
export function toEncryptedVoteCreateInput(
  vote: EncryptedVote,
  id: string,
): Prisma.EncryptedVoteUncheckedCreateInput {
  return {
    id,
    voteToken: vote.voteToken.value,
    electionId: vote.electionId,
    districtCode: vote.districtCode,
    ciphertext: vote.ciphertext.toJSON() as unknown as Prisma.InputJsonValue,
    proof: vote.proof.toJSON() as unknown as Prisma.InputJsonValue,
    submittedAt: vote.submittedAt,
  };
}

/** Projects an {@link EncryptedVote} row into the identity-free reader record. */
export function toReaderRecord(row: EncryptedVoteRow): EncryptedVoteReaderRecord {
  const ballot = toEncryptedBallot(row.ciphertext, `EncryptedVote(${row.id})`);
  const proof = toBallotProof(row.proof, `EncryptedVote(${row.id})`);
  const ballotJson = ballot.toJSON();
  const proofJson = proof.toJSON();
  return {
    voteToken: row.voteToken,
    districtCode: row.districtCode,
    // MJ-3: expose governor + council as indicator-vector arrays (normalize a
    // legacy scalar governor into a one-element array) so counting-results reads
    // a uniform per-candidate-vector shape regardless of the ballot's encoding.
    ciphertext: {
      governor: governorCiphertextVector(ballotJson.governor),
      council: ballotJson.council,
    },
    proof: {
      governor: governorProofVector(proofJson.governor),
      council: proofJson.council,
    },
  };
}

// --- ImmutableLogEntry ------------------------------------------------------

/** Rebuilds a domain {@link ImmutableLogEntry} entity from a persisted row. */
export function toDomainLogEntry(row: ImmutableLogEntryRow): ImmutableLogEntry {
  return ImmutableLogEntry.rehydrate({
    sequence: row.sequence,
    voteToken: row.voteToken,
    leafHash: row.leafHash,
    prevHash: row.prevHash,
    entryHash: row.entryHash,
    createdAt: row.createdAt,
  });
}

/** Full insert payload for an {@link ImmutableLogEntry} row. */
export function toLogEntryCreateInput(
  entry: ImmutableLogEntry,
): Prisma.ImmutableLogEntryUncheckedCreateInput {
  return {
    sequence: entry.sequence,
    voteToken: entry.voteToken,
    leafHash: entry.leafHash,
    prevHash: entry.prevHash,
    entryHash: entry.entryHash,
    createdAt: entry.createdAt,
  };
}
