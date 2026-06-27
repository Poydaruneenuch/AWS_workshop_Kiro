/**
 * TallyVotes — threshold-decrypts an election's homomorphic totals and persists
 * the per-candidate result (US-013 / US-014). It is fail-closed: it refuses to
 * decrypt while the poll is open (US-013.1, P-CR3) or before `k` distinct
 * trustee partials are collected (US-013.3, P-CR1), and it never decrypts an
 * individual ballot — only per-candidate homomorphic aggregates (ballot
 * secrecy, D3-2).
 *
 * Flow:
 *   1. load the {@link TallySession}; `null` → fail closed ({@link NotFoundError});
 *   2. guard the poll is CLOSED ({@link ElectionConfigQueryPort}); not closed →
 *      {@link ClosedPollRequiredError} (fail-closed — decrypt only when
 *      `isClosed === true`);
 *   3. load the threshold key + share publics ({@link ElectionKeyLifecyclePort});
 *      `null` → {@link ThresholdKeyUnavailableError};
 *   4. read the identity-free encrypted votes + Merkle root
 *      ({@link EncryptedVoteReaderPort}); collect trustee partials
 *      ({@link KeyShareRepository}); `< k` distinct → {@link ThresholdNotMetError};
 *   5. homomorphically aggregate every vote into the canonical per-candidate
 *      column set ({@link aggregateEncryptedVotes}) and threshold-decrypt each
 *      column with the domain {@link ThresholdCombiner} (DLEQ verified) — any
 *      failure → fail-closed domain error;
 *   6. build the {@link TallyResult} + {@link DistrictResult}s + the
 *      universal-verifiability transcript; `session.markDecrypted` (re-guards
 *      close + threshold); persist atomically ({@link TallyResultRepository});
 *      publish the pulled `counting.votes.tallied`; audit (no identity).
 *
 * The aggregated-column ORDER is canonical and shared with the trustee
 * submissions: governor candidates (candidate-number order), then districts
 * ascending, each council candidates (candidate-number order). Orchestration
 * only. Pure TypeScript — no framework / IO imports.
 */
import { Dleq, type ECPoint, type PartialDecryption } from "@election/crypto";
import type { AuditWriter, Clock, EventBus } from "@election/shared-types";
import { ActorType } from "@election/shared-types";

import { AppError, NotFoundError, Result, ValidationError, ok, err } from "../../../../core/domain";
import {
  ClosedPollRequiredError,
  DistrictResult,
  TallyResult,
  ThresholdCombiner,
  ThresholdNotMetError,
  VerificationProof,
  VoteCount,
} from "../../domain";
import type { KeyShareSubmission, TrusteeProofRecord } from "../../domain";
import { ThresholdKeyUnavailableError } from "../errors";
import type {
  CandidateView,
  DistrictResultView,
  ElectionConfigQueryPort,
  ElectionKeyLifecyclePort,
  EncryptedVoteReaderPort,
  GovernorResultView,
  KeyShareRepository,
  EncryptedVoteReaderRecord,
  ResultCandidateView,
  TallyResultRepository,
} from "../ports";
import { aggregateEncryptedVotes, type RaceConfig } from "../support/tally-aggregation";
import { toEventEnvelope } from "../support/event-envelope";

const GOVERNOR_BALLOT_TYPE = "GOVERNOR";
const COUNCIL_BALLOT_TYPE = "COUNCIL";

/** Request to tally an election's votes (EC_ADMIN-triggered). */
export interface TallyVotesRequest {
  /** Election to tally. */
  readonly electionId: string;
  /** When the tally is performed (defaults to the clock). */
  readonly now?: Date;
}

/** Result of a successful tally (the decrypted, per-candidate summary). */
export interface TallyVotesResult {
  /** The session state after the tally (`"DECRYPTED"`). */
  readonly state: string;
  /** The citywide governor result + turnout / no-vote. */
  readonly governor: GovernorResultView;
  /** The per-district council results. */
  readonly districts: DistrictResultView[];
  /** Number of districts tallied. */
  readonly districtsTallied: number;
}

/** Collaborators required by {@link TallyVotes}. */
export interface TallyVotesDeps {
  readonly results: TallyResultRepository;
  readonly keyShares: KeyShareRepository;
  readonly voteReader: EncryptedVoteReaderPort;
  readonly configQuery: ElectionConfigQueryPort;
  readonly keyLifecycle: ElectionKeyLifecyclePort;
  readonly eventBus: EventBus;
  readonly auditWriter: AuditWriter;
  readonly clock: Clock;
}

/** Internal: the fully decrypted tally (counts keyed by candidate id). */
interface ComputedTally {
  readonly turnout: number;
  readonly governorCounts: Map<string, number>;
  readonly districts: ComputedDistrict[];
}

/** Internal: one district's decrypted council totals + ballot count. */
interface ComputedDistrict {
  readonly districtCode: string;
  readonly councilCounts: Map<string, number>;
  readonly ballots: number;
}

/** Use case: threshold-decrypt + persist an election's per-candidate tally. */
export class TallyVotes {
  constructor(private readonly deps: TallyVotesDeps) {}

  async execute(request: TallyVotesRequest): Promise<Result<TallyVotesResult, AppError>> {
    const now = request.now ?? this.deps.clock.now();

    // (1) Load the session.
    const session = await this.deps.results.loadSession(request.electionId);
    if (session === null) {
      return err(
        new NotFoundError("ยังไม่มีรอบการนับ (tally session) สำหรับการเลือกตั้งนี้", {
          details: { electionId: request.electionId },
        }),
      );
    }

    // (2) Fail closed unless the poll has CLOSED (no-decrypt-before-close).
    const pollStatus = await this.deps.configQuery.getPollStatus(request.electionId, now);
    if (!pollStatus.isClosed) {
      return err(
        new ClosedPollRequiredError(undefined, {
          details: { electionId: request.electionId },
        }),
      );
    }

    // (3) Load the threshold key + share publics.
    const key = await this.deps.keyLifecycle.getThresholdKey(request.electionId);
    if (key === null) {
      return err(
        new ThresholdKeyUnavailableError(undefined, {
          details: { electionId: request.electionId },
        }),
      );
    }
    const k = key.threshold;

    // (4) Read encrypted votes + collect trustee partials; fail closed below k.
    const votes = await this.deps.voteReader.listEncryptedVotes(request.electionId);
    const submissions = await this.deps.keyShares.listByElection(request.electionId);
    const distinctTrustees = new Set(submissions.map((s) => s.trusteeId.value)).size;
    if (distinctTrustees < k) {
      return err(
        new ThresholdNotMetError(`ต้องการ partial อย่างน้อย ${k} แต่ได้ ${distinctTrustees}`, {
          details: { electionId: request.electionId, required: k, provided: distinctTrustees },
        }),
      );
    }
    const merkleRoot = await this.deps.voteReader.getMerkleRoot(request.electionId);

    // (5) Aggregate per candidate (canonical column order) + threshold-decrypt.
    const candidateIndex = await this.loadCandidateIndex(votes.map((v) => v.districtCode));
    const computed = this.computeTally(votes, submissions, k, candidateIndex.config, key.sharePublics);
    if (computed.isErr()) {
      return err(computed.unwrapErr());
    }
    const tally = computed.unwrap();

    // (6) Build the result entities + transcript.
    const built = this.buildEntities(request.electionId, tally, merkleRoot, submissions);
    if (built.isErr()) {
      return err(built.unwrapErr());
    }
    const { tallyResult, districtResults } = built.unwrap();

    // Transition the session (re-guards close + threshold), then persist atomically.
    const decrypted = session.markDecrypted({
      now,
      pollClosed: true,
      partialsCollected: distinctTrustees,
      merkleRoot,
    });
    if (decrypted.isErr()) {
      return err(decrypted.unwrapErr());
    }

    await this.deps.results.saveDecryptedResults({ session, tallyResult, districtResults });

    for (const event of session.pullDomainEvents()) {
      await this.deps.eventBus.publish(toEventEnvelope(event));
    }
    await this.deps.auditWriter.record({
      actorType: ActorType.SYSTEM,
      action: "VotesTallied",
      entityRef: request.electionId,
      metadata: { electionId: request.electionId, districtsTallied: tally.districts.length },
    });

    return ok({
      state: session.state,
      governor: this.governorView(tally, candidateIndex.byId),
      districts: this.districtViews(tally, candidateIndex.byId),
      districtsTallied: tally.districts.length,
    });
  }

  /**
   * Resolves the canonical {@link RaceConfig} (candidate ids per race, in
   * candidate-number order) plus a lookup map for result enrichment, from
   * election-admin's candidate list for each district present in the votes.
   */
  private async loadCandidateIndex(
    districtCodes: readonly string[],
  ): Promise<{ config: RaceConfig; byId: Map<string, CandidateView> }> {
    const distinct = [...new Set(districtCodes)].sort();
    const byId = new Map<string, CandidateView>();
    let governorCandidateIds: readonly string[] = [];
    const councilCandidateIdsByDistrict = new Map<string, readonly string[]>();

    for (const code of distinct) {
      const candidates = await this.deps.configQuery.getCandidates(code);
      for (const candidate of candidates) {
        byId.set(candidate.candidateId, candidate);
      }
      const governors = candidates
        .filter((c) => c.ballotType === GOVERNOR_BALLOT_TYPE)
        .slice()
        .sort((a, b) => a.number - b.number)
        .map((c) => c.candidateId);
      if (governors.length > 0 && governorCandidateIds.length === 0) {
        governorCandidateIds = governors;
      }
      const council = candidates
        .filter((c) => c.ballotType === COUNCIL_BALLOT_TYPE)
        .slice()
        .sort((a, b) => a.number - b.number)
        .map((c) => c.candidateId);
      councilCandidateIdsByDistrict.set(code, council);
    }

    return {
      config: { governorCandidateIds, councilCandidateIdsByDistrict },
      byId,
    };
  }

  /**
   * Homomorphically aggregates the encrypted votes into the canonical column set
   * and threshold-decrypts each column in order. Returns the per-candidate totals
   * or a fail-closed domain error. Wraps the pure aggregation so a thrown
   * malformed-input error becomes a {@link ValidationError} (never throws).
   */
  private computeTally(
    votes: readonly EncryptedVoteReaderRecord[],
    submissions: readonly KeyShareSubmission[],
    k: number,
    config: RaceConfig,
    sharePublics: ReadonlyMap<number, ECPoint>,
  ): Result<ComputedTally, AppError> {
    let aggregated;
    try {
      aggregated = aggregateEncryptedVotes(votes, config);
    } catch (cause) {
      if (AppError.isAppError(cause)) {
        return err(cause);
      }
      return err(
        new ValidationError("ไม่สามารถนับคะแนนได้ (ข้อมูลบัตรเข้ารหัสไม่ถูกต้อง)", { cause }),
      );
    }

    // Threshold-decrypt every canonical column; align trustee partials by column.
    const governorCounts = new Map<string, number>();
    const councilByDistrict = new Map<string, Map<string, number>>();
    for (let i = 0; i < aggregated.columns.length; i += 1) {
      const column = aggregated.columns[i]!;
      const partials = this.partialsForColumn(submissions, i);
      const recovered = ThresholdCombiner.recover(column.ciphertext, partials, k, { sharePublics });
      if (recovered.isErr()) {
        return err(recovered.unwrapErr());
      }
      const count = recovered.unwrap();
      if (column.districtCode === null) {
        governorCounts.set(column.candidateId, count);
      } else {
        let bucket = councilByDistrict.get(column.districtCode);
        if (bucket === undefined) {
          bucket = new Map<string, number>();
          councilByDistrict.set(column.districtCode, bucket);
        }
        bucket.set(column.candidateId, count);
      }
    }

    const districts: ComputedDistrict[] = aggregated.districts.map((race) => ({
      districtCode: race.districtCode!,
      councilCounts: councilByDistrict.get(race.districtCode!) ?? new Map<string, number>(),
      ballots: race.ballotCount,
    }));

    return ok({ turnout: aggregated.turnout, governorCounts, districts });
  }

  /** Collects the trustee partials aligned to canonical column `index`. */
  private partialsForColumn(
    submissions: readonly KeyShareSubmission[],
    index: number,
  ): PartialDecryption[] {
    const partials: PartialDecryption[] = [];
    for (const submission of submissions) {
      const partial = submission.partials[index];
      if (partial !== undefined) {
        partials.push(partial);
      }
    }
    return partials;
  }

  /** Builds the {@link TallyResult} + {@link DistrictResult}s + the transcript. */
  private buildEntities(
    electionId: string,
    tally: ComputedTally,
    merkleRoot: string,
    submissions: readonly KeyShareSubmission[],
  ): Result<{ tallyResult: TallyResult; districtResults: DistrictResult[] }, AppError> {
    const turnout = VoteCount.create(tally.turnout);
    if (turnout.isErr()) {
      return err(turnout.unwrapErr());
    }
    const governorVotes = sumValues(tally.governorCounts);
    const noVoteGovernor = VoteCount.create(Math.max(0, tally.turnout - governorVotes));
    if (noVoteGovernor.isErr()) {
      return err(noVoteGovernor.unwrapErr());
    }

    const governorCounts = new Map<string, VoteCount>();
    for (const [candidateId, count] of tally.governorCounts) {
      const vc = VoteCount.create(count);
      if (vc.isErr()) {
        return err(vc.unwrapErr());
      }
      governorCounts.set(candidateId, vc.unwrap());
    }

    const transcript = VerificationProof.create({
      merkleRoot,
      partialProofs: this.transcriptProofs(submissions),
      metadata: { electionId, talliedAtSource: "TallyVotes" },
    });
    if (transcript.isErr()) {
      return err(transcript.unwrapErr());
    }

    const tallyResult = TallyResult.create({
      electionId,
      governorCounts,
      turnout: turnout.unwrap(),
      noVoteGovernor: noVoteGovernor.unwrap(),
      transcript: transcript.unwrap(),
    });

    const districtResults: DistrictResult[] = [];
    for (const district of tally.districts) {
      const councilCounts = new Map<string, VoteCount>();
      let councilVotes = 0;
      for (const [candidateId, count] of district.councilCounts) {
        const vc = VoteCount.create(count);
        if (vc.isErr()) {
          return err(vc.unwrapErr());
        }
        councilCounts.set(candidateId, vc.unwrap());
        councilVotes += count;
      }
      const noVoteCouncil = VoteCount.create(Math.max(0, district.ballots - councilVotes));
      if (noVoteCouncil.isErr()) {
        return err(noVoteCouncil.unwrapErr());
      }
      districtResults.push(
        DistrictResult.create({
          electionId,
          districtCode: district.districtCode,
          councilCounts,
          noVoteCouncil: noVoteCouncil.unwrap(),
        }),
      );
    }

    return ok({ tallyResult, districtResults });
  }

  /** Flattens every trustee's per-column DLEQ proofs into the transcript. */
  private transcriptProofs(submissions: readonly KeyShareSubmission[]): TrusteeProofRecord[] {
    const records: TrusteeProofRecord[] = [];
    for (const submission of submissions) {
      for (const partial of submission.partials) {
        records.push({
          trusteeId: submission.trusteeId.value,
          index: partial.index,
          proof: Dleq.proofToJson(partial.proof),
        });
      }
    }
    return records;
  }

  /** Builds the public governor result view (enriched with candidate metadata). */
  private governorView(tally: ComputedTally, byId: ReadonlyMap<string, CandidateView>): GovernorResultView {
    const governorVotes = sumValues(tally.governorCounts);
    return {
      candidates: toCandidateViews(tally.governorCounts, byId),
      noVote: Math.max(0, tally.turnout - governorVotes),
      turnout: tally.turnout,
    };
  }

  /** Builds the public per-district council result views. */
  private districtViews(tally: ComputedTally, byId: ReadonlyMap<string, CandidateView>): DistrictResultView[] {
    return tally.districts.map((district) => {
      const councilVotes = sumValues(district.councilCounts);
      return {
        districtCode: district.districtCode,
        candidates: toCandidateViews(district.councilCounts, byId),
        noVote: Math.max(0, district.ballots - councilVotes),
      };
    });
  }
}

/** Sums all integer counts in a map. */
function sumValues(counts: ReadonlyMap<string, number>): number {
  let total = 0;
  for (const value of counts.values()) {
    total += value;
  }
  return total;
}

/** Projects per-candidate counts into result views, enriching number / name. */
function toCandidateViews(
  counts: ReadonlyMap<string, number>,
  byId: ReadonlyMap<string, CandidateView>,
): ResultCandidateView[] {
  const views: ResultCandidateView[] = [];
  for (const [candidateId, count] of counts) {
    const meta = byId.get(candidateId);
    views.push({
      candidateId,
      ...(meta === undefined ? {} : { number: meta.number, name: meta.name }),
      count,
    });
  }
  return views;
}
