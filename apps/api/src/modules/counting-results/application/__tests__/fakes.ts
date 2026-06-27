/**
 * In-memory port fakes + real-crypto fixtures for counting-results application
 * use-case tests.
 *
 * Deterministic, framework-free doubles for every port the use cases depend on:
 *   - {@link FakeClock}                      — mutable {@link Clock}
 *   - {@link RecordingEventBus}              — collects published envelopes
 *   - {@link RecordingAuditWriter}           — collects audit inputs
 *   - {@link InMemoryTallyResultRepository}  — session + results store
 *   - {@link InMemoryKeyShareRepository}     — insert-or-ignore trustee store
 *   - {@link FakeEncryptedVoteReader}        — encrypted-vote records + root
 *   - {@link FakeElectionConfigQuery}        — poll status + candidates
 *   - {@link FakeElectionKeyLifecycle}       — threshold key / `null`
 *   - {@link FakeVoteInclusionProof}         — Merkle inclusion proof / `null`
 *
 * They live under `__tests__` (test-only) and run in the `unit` Vitest project
 * (no IO). Crypto fixtures use the real `@election/crypto` threshold primitives.
 */
import {
  Dleq,
  encrypt,
  partialDecrypt,
  pointToHex,
  randomScalar,
  serializeCiphertext,
  thresholdKeyPair,
  type CiphertextHex,
  type ECPoint,
  type Share,
} from "@election/crypto";
import type {
  AuditRecord,
  AuditRecordInput,
  AuditWriter,
  Clock,
  DomainEventEnvelope,
  EventBus,
  EventHandler,
  Subscription,
} from "@election/shared-types";

import {
  DistrictResult,
  KeyShareSubmission,
  TallyResult,
  TallySession,
  Threshold,
  TrusteeId,
  type TallySessionState,
} from "../../domain";
import { aggregateEncryptedVotes, type RaceConfig } from "../support/tally-aggregation";
import type {
  CandidateView,
  ElectionConfigQueryPort,
  ElectionKeyLifecyclePort,
  EncryptedVoteReaderPort,
  EncryptedVoteReaderRecord,
  KeyShareRepository,
  PollStatusView,
  PublishedResultsView,
  ResultCandidateView,
  SaveDecryptedResultsInput,
  SaveKeyShareResult,
  TallyResultRepository,
  ThresholdKeyView,
  VoteInclusionProofPort,
  VoteInclusionProofView,
} from "../ports";
import type { SubmitKeySharePartial } from "../use-cases/submit-decryption-key-share";

export const ELECTION = "election-1";

/** Deterministic, mutable {@link Clock}. */
export class FakeClock implements Clock {
  private current: number;

  constructor(iso = "2026-06-25T18:00:00.000Z") {
    this.current = Date.parse(iso);
  }

  now(): Date {
    return new Date(this.current);
  }

  advance(ms: number): void {
    this.current += ms;
  }
}

/** {@link EventBus} fake collecting published envelopes. */
export class RecordingEventBus implements EventBus {
  readonly published: DomainEventEnvelope[] = [];

  async publish<TPayload>(event: DomainEventEnvelope<TPayload>): Promise<void> {
    this.published.push(event as DomainEventEnvelope);
  }

  subscribe<TPayload>(_eventName: string, _handler: EventHandler<TPayload>): Subscription {
    return { unsubscribe: () => undefined };
  }

  names(): string[] {
    return this.published.map((event) => event.eventName);
  }
}

/** {@link AuditWriter} fake collecting recorded inputs. */
export class RecordingAuditWriter implements AuditWriter {
  readonly records: AuditRecordInput[] = [];
  private seq = 0;

  async record(input: AuditRecordInput): Promise<AuditRecord> {
    this.records.push(input);
    this.seq += 1;
    return {
      ...input,
      id: String(this.seq),
      occurredAt: new Date(0).toISOString(),
      prevHash: "prev",
      entryHash: `entry-${this.seq}`,
    };
  }

  actions(): string[] {
    return this.records.map((record) => record.action);
  }
}

/** In-memory {@link TallyResultRepository} (session + results store). */
export class InMemoryTallyResultRepository implements TallyResultRepository {
  private session: TallySession | null = null;
  private tallyResult: TallyResult | null = null;
  private districtResults: readonly DistrictResult[] = [];
  /** Count of saveSession calls (to assert persistence). */
  sessionSaves = 0;
  /** Count of saveDecryptedResults calls. */
  decryptedSaves = 0;

  setSession(session: TallySession | null): void {
    this.session = session;
  }

  async loadSession(_electionId: string): Promise<TallySession | null> {
    return this.session;
  }

  async saveSession(session: TallySession): Promise<void> {
    this.session = session;
    this.sessionSaves += 1;
  }

  async saveDecryptedResults(input: SaveDecryptedResultsInput): Promise<void> {
    this.session = input.session;
    this.tallyResult = input.tallyResult;
    this.districtResults = input.districtResults;
    this.decryptedSaves += 1;
  }

  async findPublishedResults(electionId: string): Promise<PublishedResultsView | null> {
    if (this.session === null || this.session.state !== ("PUBLISHED" as TallySessionState)) {
      return null;
    }
    if (this.tallyResult === null) {
      return null;
    }
    return this.toView(electionId, this.tallyResult, this.districtResults);
  }

  private toView(
    electionId: string,
    result: TallyResult,
    districts: readonly DistrictResult[],
  ): PublishedResultsView {
    const governorCandidates: ResultCandidateView[] = [...result.governorCounts.entries()].map(
      ([candidateId, count]) => ({ candidateId, count: count.value }),
    );
    return {
      electionId,
      governor: {
        candidates: governorCandidates,
        noVote: result.noVoteGovernor.value,
        turnout: result.turnout.value,
      },
      districts: districts.map((district) => ({
        districtCode: district.districtCode,
        candidates: [...district.councilCounts.entries()].map(([candidateId, count]) => ({
          candidateId,
          count: count.value,
        })),
        noVote: district.noVoteCouncil.value,
      })),
      verification: { merkleRoot: result.transcript.merkleRoot },
      publishedAt: this.session?.publishedAt?.toISOString(),
    };
  }
}

/** In-memory {@link KeyShareRepository} (insert-or-ignore on electionId+trustee). */
export class InMemoryKeyShareRepository implements KeyShareRepository {
  private readonly byKey = new Map<string, KeyShareSubmission>();

  private key(electionId: string, trusteeId: string): string {
    return `${electionId}:${trusteeId}`;
  }

  async save(submission: KeyShareSubmission): Promise<SaveKeyShareResult> {
    const key = this.key(submission.electionId, submission.trusteeId.value);
    if (this.byKey.has(key)) {
      return { inserted: false };
    }
    this.byKey.set(key, submission);
    return { inserted: true };
  }

  async listByElection(electionId: string): Promise<KeyShareSubmission[]> {
    return [...this.byKey.values()].filter((s) => s.electionId === electionId);
  }

  async countByElection(electionId: string): Promise<number> {
    return (await this.listByElection(electionId)).length;
  }

  /** Test helper: seed a submission directly (bypasses the use case). */
  seed(submission: KeyShareSubmission): void {
    this.byKey.set(this.key(submission.electionId, submission.trusteeId.value), submission);
  }
}

/** Configurable {@link EncryptedVoteReaderPort}. */
export class FakeEncryptedVoteReader implements EncryptedVoteReaderPort {
  constructor(
    private readonly records: EncryptedVoteReaderRecord[],
    private readonly root = "merkle-root-hex",
  ) {}

  async listEncryptedVotes(_electionId: string): Promise<EncryptedVoteReaderRecord[]> {
    return [...this.records];
  }

  async getMerkleRoot(_electionId: string): Promise<string> {
    return this.root;
  }
}

/** Configurable {@link ElectionConfigQueryPort}. */
export class FakeElectionConfigQuery implements ElectionConfigQueryPort {
  constructor(
    private status: PollStatusView,
    private readonly candidatesByDistrict: ReadonlyMap<string, readonly CandidateView[]>,
  ) {}

  setStatus(status: PollStatusView): void {
    this.status = status;
  }

  async getPollStatus(_electionId: string, _now: Date): Promise<PollStatusView> {
    return this.status;
  }

  async getCandidates(districtCode: string): Promise<readonly CandidateView[]> {
    return this.candidatesByDistrict.get(districtCode) ?? [];
  }
}

/** Configurable {@link ElectionKeyLifecyclePort}. */
export class FakeElectionKeyLifecycle implements ElectionKeyLifecyclePort {
  constructor(private key: ThresholdKeyView | null) {}

  setUnavailable(): void {
    this.key = null;
  }

  async getThresholdKey(_electionId: string): Promise<ThresholdKeyView | null> {
    return this.key;
  }
}

/** Configurable {@link VoteInclusionProofPort}. */
export class FakeVoteInclusionProof implements VoteInclusionProofPort {
  constructor(private proof: VoteInclusionProofView | null) {}

  setProof(proof: VoteInclusionProofView | null): void {
    this.proof = proof;
  }

  async getInclusionProof(
    _electionId: string,
    _voteToken: string,
  ): Promise<VoteInclusionProofView | null> {
    return this.proof;
  }
}

// --- Crypto fixtures (real @election/crypto threshold primitives) ------------

/** A `k`-of-`n` threshold key for the test election. */
export interface ThresholdKeyFixture {
  readonly view: ThresholdKeyView;
  readonly shares: readonly Share[];
  readonly sharePublics: ReadonlyMap<number, ECPoint>;
  readonly pk: ECPoint;
}

/** Builds a `k`-of-`n` threshold key fixture (deterministic shares). */
export function buildThresholdKey(k: number, n: number, electionId = ELECTION): ThresholdKeyFixture {
  const kp = thresholdKeyPair(undefined, k, n);
  const sharePublics = new Map<number, ECPoint>(
    kp.shares.map((share, i) => [share.index, kp.sharePublics[i]!]),
  );
  const view: ThresholdKeyView = {
    electionId,
    publicKeyHex: pointToHex(kp.pk),
    threshold: k,
    trusteeCount: n,
    sharePublics,
  };
  return { view, shares: kp.shares, sharePublics, pk: kp.pk };
}

/** A test ballot: governor + council 0/1 indicator vectors (per candidate). */
export interface BallotSpec {
  readonly voteToken: string;
  readonly districtCode: string;
  readonly governor: number[];
  readonly council: number[];
}

/** Serializes a 0/1 indicator vector into hex ciphertexts under `pk`. */
function encodeVector(pk: ECPoint, vector: readonly number[]): CiphertextHex[] {
  return vector.map((m) => serializeCiphertext(encrypt(pk, m, randomScalar())));
}

/** Builds the encrypted-vote records (identity-free) for a set of ballots. */
export function buildRecords(pk: ECPoint, ballots: readonly BallotSpec[]): EncryptedVoteReaderRecord[] {
  return ballots.map((ballot) => ({
    voteToken: ballot.voteToken,
    districtCode: ballot.districtCode,
    ciphertext: {
      governor: encodeVector(pk, ballot.governor),
      council: encodeVector(pk, ballot.council),
    },
    proof: { governor: [], council: [] },
  }));
}

/**
 * Builds the canonical aggregated columns for a record set + race config (the
 * SAME columns the use cases derive), so trustee partials can be aligned.
 */
export function buildColumns(records: readonly EncryptedVoteReaderRecord[], config: RaceConfig) {
  return aggregateEncryptedVotes(records, config).columns;
}

/**
 * Builds a {@link KeyShareSubmission} for one trustee `share` over the canonical
 * columns (a partial decryption + DLEQ proof per column, in canonical order).
 */
export function buildSubmission(
  electionId: string,
  trusteeId: string,
  share: Share,
  columns: ReturnType<typeof buildColumns>,
  submittedAt: Date,
): KeyShareSubmission {
  const partials = columns.map((column) => partialDecrypt(share, column.ciphertext.c1));
  const trustee = TrusteeId.create(trusteeId);
  if (trustee.isErr()) {
    throw trustee.unwrapErr();
  }
  return KeyShareSubmission.create({
    electionId,
    trusteeId: trustee.unwrap(),
    partials,
    submittedAt,
  });
}

/**
 * Builds the serialized {@link SubmitKeySharePartial}[] a trustee would POST for
 * the canonical columns (hex c1 + hex partial + JSON DLEQ), at the trustee's
 * Shamir index.
 */
export function buildSubmitPartials(
  share: Share,
  columns: ReturnType<typeof buildColumns>,
): SubmitKeySharePartial[] {
  return columns.map((column) => {
    const partial = partialDecrypt(share, column.ciphertext.c1);
    return {
      index: share.index,
      c1: pointToHex(column.ciphertext.c1),
      partial: pointToHex(partial.partial),
      dleq: Dleq.proofToJson(partial.proof),
    };
  });
}

/** Builds a READY {@link TallySession} for an election with the given threshold. */
export function readySession(k: number, n: number, electionId = ELECTION): TallySession {
  const threshold = Threshold.create(k, n);
  if (threshold.isErr()) {
    throw threshold.unwrapErr();
  }
  return TallySession.ready({
    id: electionId,
    electionId,
    threshold: threshold.unwrap(),
    createdAt: new Date("2026-06-25T00:00:00.000Z"),
  });
}
