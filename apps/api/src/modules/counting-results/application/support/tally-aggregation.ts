/**
 * tally-aggregation — the pure, reproducible homomorphic aggregation of the
 * encrypted-vote log into per-candidate ciphertext columns (US-014.1 / P-CR2).
 *
 * Both the share-submission flow (trustees / `SubmitDecryptionKeyShare` verify
 * partials against these columns' `c1`) and `TallyVotes` (combine partials per
 * column) derive the SAME canonical column set from the SAME bulletin board, so
 * the result is universally reproducible (anyone can re-aggregate and check).
 *
 * Canonical column order (the alignment trustees' partials follow):
 *   1. the citywide GOVERNOR columns, in candidate-number order;
 *   2. then each district (district code ascending), its COUNCIL columns in
 *      candidate-number order.
 *
 * The per-candidate ordering comes from {@link RaceConfig} (built from
 * election-admin's candidate list, MJ-3 / Wave 5 coordination ensures vote-crypto
 * encodes its indicator vectors in this same order).
 *
 * Pure TypeScript — wraps the pure domain {@link HomomorphicTally} (which wraps
 * `@election/crypto`). No framework / IO imports.
 */
import type { Ciphertext } from "@election/crypto";

import { ValidationError } from "../../../../core/domain";
import { HomomorphicTally } from "../../domain";
import type { EncryptedVoteReaderRecord } from "../ports/encrypted-vote-reader-port";

/** Canonical race reference for the citywide governor race. */
export const GOVERNOR_RACE_REF = "GOVERNOR";

/** Canonical race reference for a district's council race. */
export function councilRaceRef(districtCode: string): string {
  return `COUNCIL:${districtCode}`;
}

/** Per-candidate column ordering, resolved from election-admin's candidate list. */
export interface RaceConfig {
  /** Citywide governor candidate ids, in the canonical (candidate-number) order. */
  readonly governorCandidateIds: readonly string[];
  /** Council candidate ids per district, in candidate-number order. */
  readonly councilCandidateIdsByDistrict: ReadonlyMap<string, readonly string[]>;
}

/** One aggregated, per-candidate ciphertext column to threshold-decrypt. */
export interface AggregatedColumn {
  /** The race the column belongs to ({@link GOVERNOR_RACE_REF} / `COUNCIL:<district>`). */
  readonly raceRef: string;
  /** District the column belongs to (`null` for the governor race). */
  readonly districtCode: string | null;
  /** The candidate the column counts. */
  readonly candidateId: string;
  /** The homomorphically combined ciphertext (decrypts to the candidate's total). */
  readonly ciphertext: Ciphertext;
}

/** A race's metadata (candidate ordering + how many ballots it covered). */
export interface AggregatedRace {
  /** The race reference. */
  readonly raceRef: string;
  /** District the race belongs to (`null` for the governor race). */
  readonly districtCode: string | null;
  /** Candidate ids in canonical column order. */
  readonly candidateIds: readonly string[];
  /** Number of ballots that participated in this race (for no-vote / turnout). */
  readonly ballotCount: number;
}

/** The full reproducible aggregation of an election's encrypted-vote log. */
export interface AggregatedTally {
  /** Total ballots cast (turnout) = number of encrypted-vote records. */
  readonly turnout: number;
  /** The citywide governor race metadata. */
  readonly governor: AggregatedRace;
  /** Per-district council race metadata (district code ascending). */
  readonly districts: readonly AggregatedRace[];
  /** Canonical-ordered aggregated columns (governor first, then districts). */
  readonly columns: readonly AggregatedColumn[];
}

/** Asserts a deserialized indicator vector matches the configured candidate count. */
function assertVectorLength(
  actual: number,
  expected: number,
  raceRef: string,
): void {
  if (actual !== expected) {
    throw new ValidationError(
      `tally-aggregation: ${raceRef} indicator vector length ${actual} ≠ candidate count ${expected}`,
      { details: { raceRef, actual, expected } },
    );
  }
}

/**
 * Homomorphically aggregates every encrypted vote into the canonical
 * per-candidate column set. Throws {@link ValidationError} on a shape mismatch
 * (ragged / wrong-length indicator vector, or a district with no configured
 * candidate ordering) and the crypto package's `MalformedCiphertextError` on an
 * off-curve ciphertext — both caller preconditions, surfaced fail-closed.
 */
export function aggregateEncryptedVotes(
  records: readonly EncryptedVoteReaderRecord[],
  config: RaceConfig,
): AggregatedTally {
  const columns: AggregatedColumn[] = [];

  // 1) Governor (citywide) — every record carries a governor indicator vector.
  const governorBallots = records.map((record) => {
    const vector = HomomorphicTally.deserializeBallot(record.ciphertext.governor);
    assertVectorLength(vector.length, config.governorCandidateIds.length, GOVERNOR_RACE_REF);
    return vector;
  });
  const governorColumns = HomomorphicTally.perCandidate(governorBallots);
  pushColumns(columns, GOVERNOR_RACE_REF, null, config.governorCandidateIds, governorColumns);

  // 2) Council — grouped by district, district code ascending.
  const byDistrict = new Map<string, EncryptedVoteReaderRecord[]>();
  for (const record of records) {
    const bucket = byDistrict.get(record.districtCode);
    if (bucket === undefined) {
      byDistrict.set(record.districtCode, [record]);
    } else {
      bucket.push(record);
    }
  }

  const districts: AggregatedRace[] = [];
  for (const districtCode of [...byDistrict.keys()].sort()) {
    const districtRecords = byDistrict.get(districtCode)!;
    const candidateIds = config.councilCandidateIdsByDistrict.get(districtCode);
    if (candidateIds === undefined) {
      throw new ValidationError(
        `tally-aggregation: no council candidate ordering configured for district ${districtCode}`,
        { details: { districtCode } },
      );
    }
    const raceRef = councilRaceRef(districtCode);
    const councilBallots = districtRecords.map((record) => {
      const vector = HomomorphicTally.deserializeBallot(record.ciphertext.council);
      assertVectorLength(vector.length, candidateIds.length, raceRef);
      return vector;
    });
    const councilColumns = HomomorphicTally.perCandidate(councilBallots);
    pushColumns(columns, raceRef, districtCode, candidateIds, councilColumns);
    districts.push({
      raceRef,
      districtCode,
      candidateIds,
      ballotCount: districtRecords.length,
    });
  }

  return {
    turnout: records.length,
    governor: {
      raceRef: GOVERNOR_RACE_REF,
      districtCode: null,
      candidateIds: config.governorCandidateIds,
      ballotCount: records.length,
    },
    districts,
    columns,
  };
}

/** Appends one aggregated column per candidate, aligning candidate ids ↔ columns. */
function pushColumns(
  out: AggregatedColumn[],
  raceRef: string,
  districtCode: string | null,
  candidateIds: readonly string[],
  ciphertexts: readonly Ciphertext[],
): void {
  // An empty ballot set yields no columns (all candidates implicitly zero); skip.
  if (ciphertexts.length === 0) {
    return;
  }
  if (ciphertexts.length !== candidateIds.length) {
    throw new ValidationError(
      `tally-aggregation: ${raceRef} produced ${ciphertexts.length} columns for ${candidateIds.length} candidates`,
      { details: { raceRef, columns: ciphertexts.length, candidates: candidateIds.length } },
    );
  }
  for (let j = 0; j < candidateIds.length; j += 1) {
    out.push({ raceRef, districtCode, candidateId: candidateIds[j]!, ciphertext: ciphertexts[j]! });
  }
}
