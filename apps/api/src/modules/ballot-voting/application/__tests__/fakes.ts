/**
 * In-memory port fakes for ballot-voting application use-case tests.
 *
 * Deterministic, framework-free doubles for every port the use cases depend on
 * — including the upstream {@link ElectionConfigQueryPort} (a configurable
 * stub), the `unique(voterId, electionId)` insert-or-ignore that anchors the
 * one-session-per-voter invariant, and a recording consumer stub standing in
 * for vote-crypto. They live under `__tests__` (test-only) and run in the
 * `unit` Vitest project (no IO).
 */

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

import type { BallotSession, VotingReceipt } from "../../domain";
import type {
  BallotDraft,
  BallotDraftPort,
  BallotConfirmationConsumerPort,
  BallotSessionInsertResult,
  BallotSessionRepository,
  CandidateView,
  ElectionConfigQueryPort,
  PollStatusView,
  SealedBallot,
  SealedBallotRepository,
  VotingReceiptInsertResult,
  VotingReceiptRepository,
} from "../index";

/** Deterministic, mutable {@link Clock}. */
export class FakeClock implements Clock {
  private current: number;

  constructor(iso = "2026-06-25T01:00:00.000Z") {
    this.current = Date.parse(iso);
  }

  now(): Date {
    return new Date(this.current);
  }

  nowMs(): number {
    return this.current;
  }

  nowIso(): string {
    return new Date(this.current).toISOString();
  }

  advance(ms: number): void {
    this.current += ms;
  }

  set(iso: string): void {
    this.current = Date.parse(iso);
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

  /** Names of all published events, in order. */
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

  /** Actions recorded, in order. */
  actions(): string[] {
    return this.records.map((record) => record.action);
  }
}

/** Configurable {@link ElectionConfigQueryPort} stub. */
export class FakeElectionConfigQuery implements ElectionConfigQueryPort {
  private candidates: CandidateView[] = [];
  private pollStatus: PollStatusView = { state: "OPEN" as PollStatusView["state"], isVotingOpen: true };
  /** Count of getPollStatus calls (to assert the confirm re-check). */
  pollStatusReads = 0;

  async getCandidates(districtCode: string): Promise<readonly CandidateView[]> {
    return this.candidates.filter((c) => c.districtCode === null || c.districtCode === districtCode);
  }

  async getPollStatus(_electionId: string, _now: Date): Promise<PollStatusView> {
    this.pollStatusReads += 1;
    return this.pollStatus;
  }

  /** Test helper: set the candidate roster. */
  setCandidates(candidates: CandidateView[]): void {
    this.candidates = candidates;
  }

  /** Test helper: open/close the poll. */
  setVotingOpen(isVotingOpen: boolean): void {
    this.pollStatus = {
      state: (isVotingOpen ? "OPEN" : "CLOSED") as PollStatusView["state"],
      isVotingOpen,
    };
  }
}

/** In-memory {@link BallotDraftPort} keyed by ballotSessionId. */
export class InMemoryBallotDraftStore implements BallotDraftPort {
  private readonly store = new Map<string, BallotDraft>();

  async save(draft: BallotDraft): Promise<void> {
    this.store.set(draft.ballotSessionId, draft);
  }

  async get(ballotSessionId: string): Promise<BallotDraft | null> {
    return this.store.get(ballotSessionId) ?? null;
  }

  async delete(ballotSessionId: string): Promise<void> {
    this.store.delete(ballotSessionId);
  }

  /** Test helper: does a draft exist? */
  has(ballotSessionId: string): boolean {
    return this.store.has(ballotSessionId);
  }
}

/**
 * In-memory {@link BallotSessionRepository} simulating the
 * `unique(voterId, electionId)` constraint via insert-or-ignore.
 */
export class InMemoryBallotSessionRepository implements BallotSessionRepository {
  private readonly store = new Map<string, BallotSession>();

  private key(voterId: string, electionId: string): string {
    return `${voterId}::${electionId}`;
  }

  async insertIfAbsent(session: BallotSession): Promise<BallotSessionInsertResult> {
    const key = this.key(session.voterId, session.electionId);
    const existing = this.store.get(key);
    if (existing !== undefined) {
      return { inserted: false, current: existing };
    }
    this.store.set(key, session);
    return { inserted: true, current: session };
  }

  async findByVoterAndElection(
    voterId: string,
    electionId: string,
  ): Promise<BallotSession | null> {
    return this.store.get(this.key(voterId, electionId)) ?? null;
  }

  async save(session: BallotSession): Promise<void> {
    this.store.set(this.key(session.voterId, session.electionId), session);
  }

  /** Test helper: seed a session directly. */
  seed(session: BallotSession): void {
    this.store.set(this.key(session.voterId, session.electionId), session);
  }

  /** Test helper: count of stored sessions (assert no duplicates). */
  size(): number {
    return this.store.size;
  }
}

/** In-memory {@link VotingReceiptRepository} keyed by ballotSessionId. */
export class InMemoryVotingReceiptRepository implements VotingReceiptRepository {
  private readonly store = new Map<string, VotingReceipt>();

  async save(receipt: VotingReceipt): Promise<void> {
    this.store.set(receipt.ballotSessionId, receipt);
  }

  async insertIfAbsent(receipt: VotingReceipt): Promise<VotingReceiptInsertResult> {
    const existing = this.store.get(receipt.ballotSessionId);
    if (existing !== undefined) {
      return { inserted: false, current: existing };
    }
    this.store.set(receipt.ballotSessionId, receipt);
    return { inserted: true, current: receipt };
  }

  async findByBallotSession(ballotSessionId: string): Promise<VotingReceipt | null> {
    return this.store.get(ballotSessionId) ?? null;
  }

  /** Test helper: number of receipts issued. */
  size(): number {
    return this.store.size;
  }
}

/** In-memory {@link SealedBallotRepository} keyed by ballotSessionId. */
export class InMemorySealedBallotRepository implements SealedBallotRepository {
  private readonly store = new Map<string, SealedBallot>();

  async save(sealed: SealedBallot): Promise<void> {
    this.store.set(sealed.ballotSessionId, sealed);
  }

  async findByBallotSession(ballotSessionId: string): Promise<SealedBallot | null> {
    return this.store.get(ballotSessionId) ?? null;
  }

  async delete(ballotSessionId: string): Promise<void> {
    this.store.delete(ballotSessionId);
  }

  /** Test helper: does a seal exist? */
  has(ballotSessionId: string): boolean {
    return this.store.has(ballotSessionId);
  }
}

/** Recording {@link BallotConfirmationConsumerPort} stub (stands in for vote-crypto). */
export class RecordingConfirmationConsumer implements BallotConfirmationConsumerPort {
  readonly accepted: SealedBallot[] = [];

  async acceptConfirmedBallot(sealed: SealedBallot): Promise<void> {
    this.accepted.push(sealed);
  }
}

/** Builds a {@link CandidateView} for the GOVERNOR ballot. */
export function governorCandidate(candidateId: string, number: number): CandidateView {
  return {
    candidateId,
    ballotType: "GOVERNOR" as CandidateView["ballotType"],
    districtCode: null,
    number,
    name: `ผู้ว่าฯ ${number}`,
    party: `พรรค ${number}`,
    photoUrl: null,
  };
}

/** Builds a {@link CandidateView} for a district's COUNCIL ballot. */
export function councilCandidate(
  candidateId: string,
  number: number,
  districtCode: string,
): CandidateView {
  return {
    candidateId,
    ballotType: "COUNCIL" as CandidateView["ballotType"],
    districtCode,
    number,
    name: `สก. ${number}`,
    party: null,
    photoUrl: null,
  };
}
