/**
 * In-memory port fakes for identity-auth application use-case tests.
 *
 * These are deterministic, framework-free doubles for every port the use cases
 * depend on. They live under `__tests__` (test-only) and mirror the eventual
 * infrastructure adapters' observable behaviour closely enough to exercise the
 * orchestration logic — including OTP single-use (P-IA2) and lockout.
 */

import type {
  AuditRecord,
  AuditRecordInput,
  AuditWriter,
  Clock,
  DigitalIdPort,
  DigitalIdSendOtpRequest,
  DigitalIdSendOtpResult,
  DigitalIdVerifyIdentityRequest,
  DigitalIdVerifyIdentityResult,
  DigitalIdVerifyOtpRequest,
  DigitalIdVerifyOtpResult,
  DomainEventEnvelope,
  EventBus,
  EventHandler,
  Subscription,
} from "@election/shared-types";

import type {
  IssueSessionRequest,
  IssuedSession,
  LockoutSnapshot,
  LockoutStatePort,
  OtpChallengeState,
  OtpConsumeResult,
  OtpStatePort,
  SessionIssuerPort,
} from "../index";

/** Deterministic, mutable {@link Clock}. */
export class FakeClock implements Clock {
  private current: number;

  constructor(iso = "2026-01-01T00:00:00.000Z") {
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

/** In-memory {@link OtpStatePort} with strict single-use consume semantics. */
export class InMemoryOtpState implements OtpStatePort {
  private readonly store = new Map<string, OtpChallengeState>();
  /** Records every consume call (for assertions). */
  readonly consumed: string[] = [];

  async put(otpRef: string, state: OtpChallengeState): Promise<void> {
    this.store.set(otpRef, state);
  }

  async get(otpRef: string): Promise<OtpChallengeState | null> {
    return this.store.get(otpRef) ?? null;
  }

  async consume(otpRef: string): Promise<OtpConsumeResult> {
    this.consumed.push(otpRef);
    const state = this.store.get(otpRef);
    if (state === undefined) {
      return { status: "not_found" };
    }
    // Single-use: invalidate so a second consume/get can never succeed.
    this.store.delete(otpRef);
    return { status: "consumed", state };
  }

  /** Test helper: is a ref still active? */
  has(otpRef: string): boolean {
    return this.store.has(otpRef);
  }
}

/** In-memory {@link LockoutStatePort} keyed by subject. */
export class InMemoryLockoutState implements LockoutStatePort {
  private readonly attempts = new Map<string, number>();
  private readonly locks = new Map<string, string>();

  async read(subject: string): Promise<LockoutSnapshot> {
    return {
      attemptCount: this.attempts.get(subject) ?? 0,
      lockedUntil: this.locks.get(subject) ?? null,
    };
  }

  async increment(subject: string): Promise<LockoutSnapshot> {
    const next = (this.attempts.get(subject) ?? 0) + 1;
    this.attempts.set(subject, next);
    return { attemptCount: next, lockedUntil: this.locks.get(subject) ?? null };
  }

  async lock(subject: string, lockedUntil: string): Promise<void> {
    // Monotonic: never relax an existing, later lock window.
    const existing = this.locks.get(subject);
    if (existing === undefined || Date.parse(lockedUntil) > Date.parse(existing)) {
      this.locks.set(subject, lockedUntil);
    }
  }
}

/** {@link SessionIssuerPort} fake minting a deterministic token. */
export class FakeSessionIssuer implements SessionIssuerPort {
  /** Records every issued request (for assertions). */
  readonly issued: IssueSessionRequest[] = [];

  constructor(private readonly expiresIn = 900) {}

  async issueSession(request: IssueSessionRequest): Promise<IssuedSession> {
    this.issued.push(request);
    return {
      accessToken: `token-${request.sub}-${request.role}`,
      expiresIn: this.expiresIn,
    };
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

/**
 * Permissive {@link DigitalIdPort} fake for property tests: `verifyOtp` returns
 * `verified` iff the submitted code equals `expectedCode` (regardless of any
 * internal attempt counter), so single-use is governed purely by
 * {@link InMemoryOtpState} + the {@link VerifyOtp} logic (isolates P-IA2).
 */
export class StubDigitalId implements DigitalIdPort {
  constructor(
    private readonly expectedCode: string,
    private readonly remainingOnInvalid = 4,
  ) {}

  async verifyIdentity(
    _request: DigitalIdVerifyIdentityRequest,
  ): Promise<DigitalIdVerifyIdentityResult> {
    return {
      status: "verified",
      identity: {
        subject: "sub-stub",
        idTokenRef: "idtok-stub",
        verifiedAt: new Date(0).toISOString(),
      },
    };
  }

  async sendOtp(_request: DigitalIdSendOtpRequest): Promise<DigitalIdSendOtpResult> {
    return {
      status: "sent",
      otpRef: "otp-stub",
      expiresAt: new Date(Date.now() + 300_000).toISOString(),
      channel: "sms",
    };
  }

  async verifyOtp(request: DigitalIdVerifyOtpRequest): Promise<DigitalIdVerifyOtpResult> {
    if (request.code === this.expectedCode) {
      return { status: "verified", verifiedAt: new Date(0).toISOString() };
    }
    return { status: "invalid", remainingAttempts: this.remainingOnInvalid };
  }
}
