/**
 * In-memory port fakes for election-admin application use-case tests.
 *
 * Deterministic, framework-free doubles for every port the use cases depend on.
 * They live under `__tests__` (test-only) and mirror the eventual
 * infrastructure adapters' observable behaviour closely enough to exercise the
 * orchestration logic (state transitions, event publication, scheduling, audit).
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

import { ElectionStatus } from "../../domain";
import type { Election, PollSchedule } from "../../domain";
import type {
  ElectionRepositoryPort,
  MetricsAggregatorPort,
  MonitorSnapshot,
  PollSchedulerPort,
} from "../index";

/** Deterministic, mutable {@link Clock}. */
export class FakeClock implements Clock {
  private current: number;

  constructor(iso = "2026-05-01T00:00:00.000Z") {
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

/** In-memory {@link ElectionRepositoryPort} keyed by id and electionId. */
export class InMemoryElectionRepository implements ElectionRepositoryPort {
  private readonly elections = new Map<string, Election>();
  private readonly schedulesById = new Map<string, PollSchedule>();
  private readonly schedulesByElection = new Map<string, PollSchedule>();

  async saveElection(election: Election): Promise<void> {
    this.elections.set(election.id, election);
  }

  async loadElection(electionId: string): Promise<Election | null> {
    return this.elections.get(electionId) ?? null;
  }

  async findActiveElection(): Promise<Election | null> {
    for (const election of this.elections.values()) {
      if (election.status === ElectionStatus.ACTIVE) {
        return election;
      }
    }
    return null;
  }

  async savePollSchedule(schedule: PollSchedule): Promise<void> {
    this.schedulesById.set(schedule.id, schedule);
    this.schedulesByElection.set(schedule.electionId, schedule);
  }

  async loadPollSchedule(scheduleId: string): Promise<PollSchedule | null> {
    return this.schedulesById.get(scheduleId) ?? null;
  }

  async loadPollScheduleByElection(electionId: string): Promise<PollSchedule | null> {
    return this.schedulesByElection.get(electionId) ?? null;
  }

  /** Test helper: directly seed an election. */
  seedElection(election: Election): void {
    this.elections.set(election.id, election);
  }

  /** Test helper: directly seed a schedule. */
  seedSchedule(schedule: PollSchedule): void {
    this.schedulesById.set(schedule.id, schedule);
    this.schedulesByElection.set(schedule.electionId, schedule);
  }
}

/** Records every scheduler interaction (for assertions). */
export class RecordingPollScheduler implements PollSchedulerPort {
  readonly opens: Array<{ electionId: string; openAt: string }> = [];
  readonly closes: Array<{ electionId: string; closeAt: string }> = [];
  readonly cancels: string[] = [];

  async scheduleOpen(electionId: string, openAt: Date): Promise<void> {
    this.opens.push({ electionId, openAt: openAt.toISOString() });
  }

  async scheduleClose(electionId: string, closeAt: Date): Promise<void> {
    this.closes.push({ electionId, closeAt: closeAt.toISOString() });
  }

  async cancel(electionId: string): Promise<void> {
    this.cancels.push(electionId);
  }
}

/** {@link MetricsAggregatorPort} fake returning a fixed snapshot. */
export class StubMetricsAggregator implements MetricsAggregatorPort {
  /** Every electionId requested (for assertions). */
  readonly requested: string[] = [];

  constructor(private readonly snapshotFor: (electionId: string) => MonitorSnapshot) {}

  async getSnapshot(electionId: string): Promise<MonitorSnapshot> {
    this.requested.push(electionId);
    return this.snapshotFor(electionId);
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

/** A representative {@link MonitorSnapshot} for read-side tests. */
export function sampleSnapshot(electionId: string): MonitorSnapshot {
  return {
    electionId,
    turnout: { eligibleVoters: 1000, totalVotes: 250, turnoutPercentage: 25 },
    byDistrict: [{ districtCode: "BKK-01", totalVotes: 100, turnoutPercentage: 20 }],
    systemHealth: { status: "HEALTHY", activeSessions: 42, avgResponseTimeMs: 120, errorRate: 0.001 },
    securityEvents: { total: 3, critical: 0, lastEventAt: "2026-05-01T01:00:00.000Z" },
    capturedAt: "2026-05-01T01:00:00.000Z",
  };
}
