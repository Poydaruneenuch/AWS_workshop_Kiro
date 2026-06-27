/**
 * In-memory port fakes for voter-registration application use-case tests.
 *
 * Deterministic, framework-free doubles for every unit-local port the use cases
 * depend on. They live under `__tests__` (test-only) and mirror the eventual
 * infrastructure adapters' observable behaviour closely enough to exercise the
 * orchestration logic — including the `unique(voterId, electionId)`
 * insert-or-ignore that anchors the double-vote invariant (P-VR1).
 *
 * The external ACL ports (CivilRegistryPort / CentralPollingPort) reuse the
 * foundation in-memory mocks under `src/test/mocks/external`.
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
  VoterRef,
} from "@election/shared-types";
import { toDistrictCode } from "@election/shared-types";

import { VoteCastState } from "../../domain";
import type { OnlineRegistration, RegistrationWindow, VoteCastStatus } from "../../domain";
import type {
  CachedEligibility,
  EligibilityCachePort,
  RegistrationRepository,
  RegistrationWindowRepository,
  UpsertVoterInput,
  VoteCastInsertResult,
  VoteCastRepository,
  VoterRepository,
} from "../index";

/** Deterministic, mutable {@link Clock}. */
export class FakeClock implements Clock {
  private current: number;

  constructor(iso = "2026-03-01T00:00:00.000Z") {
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

  /** Advances the clock by `ms` milliseconds. */
  advance(ms: number): void {
    this.current += ms;
  }

  /** Sets the clock to a specific ISO instant. */
  set(iso: string): void {
    this.current = Date.parse(iso);
  }
}

/** {@link EventBus} fake collecting published envelopes. */
export class RecordingEventBus implements EventBus {
  /** Every published envelope, in order. */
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
  /** Every recorded input, in order. */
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

/** In-memory {@link EligibilityCachePort} (non-PII), keyed by nationalIdHash. */
export class InMemoryEligibilityCache implements EligibilityCachePort {
  private readonly store = new Map<string, CachedEligibility>();
  /** Count of `get` calls (to assert cache hits/misses). */
  reads = 0;
  /** Count of `set` calls. */
  writes = 0;

  async get(nationalIdHash: string): Promise<CachedEligibility | null> {
    this.reads += 1;
    return this.store.get(nationalIdHash) ?? null;
  }

  async set(nationalIdHash: string, value: CachedEligibility): Promise<void> {
    this.writes += 1;
    this.store.set(nationalIdHash, value);
  }

  /** Test helper: seed a cached entry directly. */
  seed(nationalIdHash: string, value: CachedEligibility): void {
    this.store.set(nationalIdHash, value);
  }
}

/** In-memory {@link VoterRepository} with stable id assignment by hash. */
export class InMemoryVoterRepository implements VoterRepository {
  private readonly byHash = new Map<string, VoterRef>();
  private readonly byId = new Map<string, VoterRef>();
  private seq = 0;
  /** Count of `upsertByNationalIdHash` calls (to assert no re-upsert on cache hits). */
  upserts = 0;

  async upsertByNationalIdHash(input: UpsertVoterInput): Promise<VoterRef> {
    this.upserts += 1;
    const existing = this.byHash.get(input.nationalIdHash);
    if (existing !== undefined) {
      return existing;
    }
    this.seq += 1;
    const ref: VoterRef = {
      voterId: `voter-${this.seq}`,
      districtCode: toDistrictCode(input.districtCode),
    };
    this.byHash.set(input.nationalIdHash, ref);
    this.byId.set(ref.voterId, ref);
    return ref;
  }

  async findById(voterId: string): Promise<VoterRef | null> {
    return this.byId.get(voterId) ?? null;
  }

  /** Test helper: seed a voter directly. */
  seed(voterId: string, districtCode: string): VoterRef {
    const ref: VoterRef = { voterId, districtCode: toDistrictCode(districtCode) };
    this.byId.set(voterId, ref);
    return ref;
  }
}

/** In-memory {@link RegistrationRepository} keyed by (voterId, electionId). */
export class InMemoryRegistrationRepository implements RegistrationRepository {
  private readonly store = new Map<string, OnlineRegistration>();

  private key(voterId: string, electionId: string): string {
    return `${voterId}::${electionId}`;
  }

  async save(registration: OnlineRegistration): Promise<void> {
    this.store.set(this.key(registration.voterId, registration.electionId), registration);
  }

  async findByVoterAndElection(
    voterId: string,
    electionId: string,
  ): Promise<OnlineRegistration | null> {
    return this.store.get(this.key(voterId, electionId)) ?? null;
  }
}

/**
 * In-memory {@link VoteCastRepository} simulating the `unique(voterId, electionId)`
 * constraint via insert-or-ignore (the P-VR1 source of truth).
 */
export class InMemoryVoteCastRepository implements VoteCastRepository {
  private readonly store = new Map<string, VoteCastStatus>();

  private key(voterId: string, electionId: string): string {
    return `${voterId}::${electionId}`;
  }

  async insertIfAbsent(status: VoteCastStatus): Promise<VoteCastInsertResult> {
    const key = this.key(status.voterId, status.electionId);
    const existing = this.store.get(key);
    if (existing !== undefined) {
      return { inserted: false, current: existing };
    }
    this.store.set(key, status);
    return { inserted: true, current: status };
  }

  async findByVoterAndElection(
    voterId: string,
    electionId: string,
  ): Promise<VoteCastStatus | null> {
    return this.store.get(this.key(voterId, electionId)) ?? null;
  }

  async listPending(electionId?: string): Promise<VoteCastStatus[]> {
    const pending: VoteCastStatus[] = [];
    for (const status of this.store.values()) {
      if (status.state !== VoteCastState.PENDING_RECONCILIATION) {
        continue;
      }
      if (electionId !== undefined && status.electionId !== electionId) {
        continue;
      }
      pending.push(status);
    }
    return pending;
  }

  async save(status: VoteCastStatus): Promise<void> {
    this.store.set(this.key(status.voterId, status.electionId), status);
  }

  /** Test helper: seed a cast directly. */
  seed(status: VoteCastStatus): void {
    this.store.set(this.key(status.voterId, status.electionId), status);
  }
}

/** In-memory {@link RegistrationWindowRepository} keyed by electionId. */
export class InMemoryRegistrationWindowRepository implements RegistrationWindowRepository {
  private readonly store = new Map<string, RegistrationWindow>();

  async findByElection(electionId: string): Promise<RegistrationWindow | null> {
    return this.store.get(electionId) ?? null;
  }

  /** Test helper: seed a window for an election. */
  seed(electionId: string, window: RegistrationWindow): void {
    this.store.set(electionId, window);
  }
}
