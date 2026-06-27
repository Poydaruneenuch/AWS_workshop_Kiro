/**
 * In-memory port fakes for vote-crypto application use-case tests.
 *
 * Deterministic, framework-free doubles for every port the use cases depend on:
 *   - {@link FakeClock}                         — mutable {@link Clock}
 *   - {@link RecordingEventBus}                 — collects published envelopes
 *   - {@link RecordingAuditWriter}              — collects audit inputs
 *   - {@link FakeElectionKeyProvider}           — configurable key / `null`
 *   - {@link InMemoryEncryptedVoteLog}          — the atomic vote+log store; it
 *     reproduces the infra contract (read tail → derive next entry via
 *     {@link ImmutableLogChain} → insert-or-ignore on `unique(voteToken)`),
 *     so the idempotency / sequencing behaviour the use cases rely on is
 *     exercised exactly as the Prisma adapter (Wave 4) must implement it.
 *   - {@link InMemoryBulletinCheckpointRepository}
 *
 * They live under `__tests__` (test-only) and run in the `unit` Vitest project
 * (no IO). Crypto fixtures use the real `@election/crypto` primitives.
 */
import {
  type CiphertextHex,
  type DisjunctiveProofJson,
  encrypt,
  keygen,
  prove,
  proofToJson,
  randomScalar,
  serializeCiphertext,
  serializePublicKey,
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

import { EncryptedVote, ImmutableLogChain, ImmutableLogEntry } from "../../domain";
import type {
  AppendAtomicResult,
  BulletinCheckpoint,
  BulletinCheckpointRepository,
  ElectionKeyProviderPort,
  ElectionPublicKeyView,
  EncryptedVoteLogRepository,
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

/** Configurable {@link ElectionKeyProviderPort} stub. */
export class FakeElectionKeyProvider implements ElectionKeyProviderPort {
  /** Count of getElectionPublicKey calls (to assert caching / call counts). */
  reads = 0;

  constructor(private key: ElectionPublicKeyView | null) {}

  async getElectionPublicKey(electionId: string): Promise<ElectionPublicKeyView | null> {
    this.reads += 1;
    if (this.key === null) {
      return null;
    }
    return { ...this.key, electionId };
  }

  /** Test helper: switch to an unavailable key. */
  setUnavailable(): void {
    this.key = null;
  }
}

/**
 * In-memory {@link EncryptedVoteLogRepository} reproducing the atomic
 * append-or-ignore + hash-chain sequencing the infra adapter owns.
 */
export class InMemoryEncryptedVoteLog implements EncryptedVoteLogRepository {
  private readonly votes = new Map<string, EncryptedVote>();
  private readonly entries: ImmutableLogEntry[] = [];

  async appendAtomic(vote: EncryptedVote): Promise<AppendAtomicResult> {
    const token = vote.voteToken.value;
    // Insert-or-ignore on unique(voteToken) — idempotency (D3-7).
    const existing = this.entries.find((e) => e.voteToken === token);
    if (existing !== undefined) {
      return { inserted: false, entry: existing };
    }

    const tail = this.entries[this.entries.length - 1];
    const entry = ImmutableLogChain.append({
      sequence: tail === undefined ? 1n : tail.sequence + 1n,
      prevEntryHashHex: tail === undefined ? ImmutableLogChain.GENESIS_PREV_HEX : tail.entryHash,
      voteToken: token,
      payloadBytes: vote.toLeafPayload(),
      createdAt: vote.submittedAt,
    });
    this.votes.set(token, vote);
    this.entries.push(entry);
    return { inserted: true, entry };
  }

  async findByVoteToken(voteToken: string): Promise<EncryptedVote | null> {
    return this.votes.get(voteToken) ?? null;
  }

  async listEntries(_electionId: string): Promise<ImmutableLogEntry[]> {
    return [...this.entries];
  }

  async getEntryByVoteToken(voteToken: string): Promise<ImmutableLogEntry | null> {
    return this.entries.find((e) => e.voteToken === voteToken) ?? null;
  }

  /** Test helper: number of stored entries. */
  size(): number {
    return this.entries.length;
  }
}

/** In-memory {@link BulletinCheckpointRepository} keyed by election. */
export class InMemoryBulletinCheckpointRepository implements BulletinCheckpointRepository {
  readonly saved: BulletinCheckpoint[] = [];

  async save(checkpoint: BulletinCheckpoint): Promise<void> {
    this.saved.push(checkpoint);
  }

  async findLatest(electionId: string): Promise<BulletinCheckpoint | null> {
    const forElection = this.saved.filter((c) => c.electionId === electionId);
    return forElection[forElection.length - 1] ?? null;
  }
}

// --- Crypto fixtures (real @election/crypto) ---------------------------------

/** Shared dev keypair for building valid ballot fixtures. */
const { pk } = keygen(new TextEncoder().encode("vote-crypto-application-test-key"));

/** Compressed-hex public key for the shared test keypair. */
export const TEST_PUBLIC_KEY_HEX = serializePublicKey(pk);

/** A published-key view for the {@link FakeElectionKeyProvider}. */
export function testElectionKey(electionId = "election-1"): ElectionPublicKeyView {
  return {
    electionId,
    publicKeyHex: TEST_PUBLIC_KEY_HEX,
    scheme: "exponential-elgamal",
    curve: "secp256k1",
  };
}

/** Allowed plaintext set for a 0/1 selection ciphertext. */
export const ALLOWED_BINARY = [0, 1];

/** Builds a valid (ciphertext, proof) pair encoding `m` under the test key. */
export function validComponent(m: 0 | 1): {
  ciphertext: CiphertextHex;
  proof: DisjunctiveProofJson;
} {
  const r = randomScalar();
  const ct = encrypt(pk, m, r);
  const proof = prove(pk, ct, m, r, ALLOWED_BINARY);
  return { ciphertext: serializeCiphertext(ct), proof: proofToJson(proof) };
}
