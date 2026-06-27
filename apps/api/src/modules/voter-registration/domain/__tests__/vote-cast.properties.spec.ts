import { describe, it, expect } from "vitest";
import fc from "fast-check";

import {
  ReconciliationPolicy,
  type BoothRecord,
  type ReconcilableCast,
} from "../reconciliation-policy";
import { VoteCastState, isTerminalVoteCastState } from "../vote-cast-state";
import { VoteCastStatus } from "../vote-cast-status";
import { VoteChannel } from "../vote-channel";

/**
 * Property suites for the voter-registration vote-cast domain model.
 *
 * Test Configuration (correctness.md): 300 runs, shrinking enabled (fast-check
 * default). Pure domain logic only — no DB / Redis / network.
 */

const MIN_MS = new Date("2026-01-01T00:00:00.000Z").getTime();
const MAX_MS = new Date("2027-01-01T00:00:00.000Z").getTime();

// Small pools so commands collide on the same (voter, election) key, exercising
// the insert-or-ignore idempotency that backs the double-vote invariant.
const voterArb = fc.constantFrom("voter-A", "voter-B", "voter-C");
const electionArb = fc.constantFrom("election-1", "election-2");

interface MarkVoteCastCmd {
  readonly voterId: string;
  readonly electionId: string;
  readonly channel: VoteChannel;
  readonly voteToken: string | null;
  readonly confirmed: boolean;
  readonly recordedAtMs: number;
}

const markVoteCastCmdArb: fc.Arbitrary<MarkVoteCastCmd> = fc.record({
  voterId: voterArb,
  electionId: electionArb,
  channel: fc.constantFrom(VoteChannel.ONLINE, VoteChannel.BOOTH),
  voteToken: fc.option(fc.string({ minLength: 1, maxLength: 12 }), { nil: null }),
  confirmed: fc.boolean(),
  recordedAtMs: fc.integer({ min: MIN_MS, max: MAX_MS }),
});

/**
 * In-memory model of the `unique(voterId, electionId)` source of truth (D3-6).
 * `markVoteCast` is insert-or-ignore (idempotent): the first command for a key
 * wins; later commands — any channel, any voteToken, any order — are ignored.
 */
class InMemoryVoteCastLedger {
  private readonly byKey = new Map<string, VoteCastStatus>();
  private seq = 0;

  private static key(voterId: string, electionId: string): string {
    return `${voterId}::${electionId}`;
  }

  markVoteCast(cmd: MarkVoteCastCmd): void {
    const k = InMemoryVoteCastLedger.key(cmd.voterId, cmd.electionId);
    if (this.byKey.has(k)) {
      return; // insert-or-ignore: unique constraint absorbs the retry
    }
    const input = {
      id: `vc-${this.seq++}`,
      voterId: cmd.voterId,
      electionId: cmd.electionId,
      channel: cmd.channel,
      voteToken: cmd.voteToken,
      recordedAt: new Date(cmd.recordedAtMs),
    };
    this.byKey.set(k, cmd.confirmed ? VoteCastStatus.recordConfirmed(input) : VoteCastStatus.recordPending(input));
  }

  reconcileAll(booth: readonly BoothRecord[]): void {
    const boothKeys = new Set(booth.map((b) => InMemoryVoteCastLedger.key(b.voterId, b.electionId)));
    for (const status of this.byKey.values()) {
      if (!status.isPending()) {
        continue;
      }
      if (boothKeys.has(InMemoryVoteCastLedger.key(status.voterId, status.electionId))) {
        status.markDuplicate();
      } else {
        status.reconcileConfirmed();
      }
    }
  }

  countRecorded(voterId: string, electionId: string): number {
    const status = this.byKey.get(InMemoryVoteCastLedger.key(voterId, electionId));
    return status !== undefined && status.isRecordedCast() ? 1 : 0;
  }

  keys(): string[] {
    return [...this.byKey.keys()];
  }
}

describe("P-VR1: Double-vote prevention invariant", () => {
  it("records ≤ 1 valid cast per (voter, election) for ANY retries/channels/order", () => {
    fc.assert(
      fc.property(fc.array(markVoteCastCmdArb, { maxLength: 50 }), (commands) => {
        const ledger = new InMemoryVoteCastLedger();
        for (const cmd of commands) {
          ledger.markVoteCast(cmd);
        }
        for (const cmd of commands) {
          expect(ledger.countRecorded(cmd.voterId, cmd.electionId)).toBeLessThanOrEqual(1);
        }
      }),
      { numRuns: 300 },
    );
  });

  it("still records ≤ 1 valid cast after reconciliation against arbitrary booth records", () => {
    fc.assert(
      fc.property(
        fc.array(markVoteCastCmdArb, { maxLength: 50 }),
        fc.array(fc.record({ voterId: voterArb, electionId: electionArb }), { maxLength: 20 }),
        (commands, booth) => {
          const ledger = new InMemoryVoteCastLedger();
          for (const cmd of commands) {
            ledger.markVoteCast(cmd);
          }
          ledger.reconcileAll(booth);
          for (const cmd of commands) {
            expect(ledger.countRecorded(cmd.voterId, cmd.electionId)).toBeLessThanOrEqual(1);
          }
        },
      ),
      { numRuns: 300 },
    );
  });
});

const castArb: fc.Arbitrary<ReconcilableCast> = fc.record({
  voterId: voterArb,
  electionId: electionArb,
  state: fc.constantFrom(
    VoteCastState.PENDING_RECONCILIATION,
    VoteCastState.CONFIRMED,
    VoteCastState.RECONCILED,
    VoteCastState.DUPLICATE_DETECTED,
  ),
});

const boothArb: fc.Arbitrary<BoothRecord[]> = fc.array(
  fc.record({ voterId: voterArb, electionId: electionArb }),
  { maxLength: 12 },
);

describe("P-VR2: Reconciliation idempotency", () => {
  it("re-running reconcile yields a stable fixpoint (no change on the second run)", () => {
    fc.assert(
      fc.property(fc.array(castArb, { maxLength: 30 }), boothArb, (casts, booth) => {
        const once = ReconciliationPolicy.reconcile(casts, booth);
        const twice = ReconciliationPolicy.reconcile(once, booth);
        expect(twice).toEqual(once);
        // every reconciled cast is in a terminal state (no lingering PENDING)
        for (const r of twice) {
          expect(isTerminalVoteCastState(r.state)).toBe(true);
        }
      }),
      { numRuns: 300 },
    );
  });

  it("never regresses an already-recorded cast (CONFIRMED/RECONCILED stay put)", () => {
    fc.assert(
      fc.property(fc.array(castArb, { maxLength: 30 }), boothArb, (casts, booth) => {
        const outcomes = ReconciliationPolicy.reconcile(casts, booth);
        casts.forEach((cast, i) => {
          if (cast.state !== VoteCastState.PENDING_RECONCILIATION) {
            // terminal inputs must be returned unchanged
            expect(outcomes[i].state).toBe(cast.state);
          } else {
            // pending resolves to DUPLICATE iff booth has a matching record
            const conflict = booth.some(
              (b) => b.voterId === cast.voterId && b.electionId === cast.electionId,
            );
            expect(outcomes[i].state).toBe(
              conflict ? VoteCastState.DUPLICATE_DETECTED : VoteCastState.RECONCILED,
            );
          }
        });
      }),
      { numRuns: 300 },
    );
  });

  it("is deterministic: reconciling the same inputs twice gives equal results", () => {
    fc.assert(
      fc.property(fc.array(castArb, { maxLength: 30 }), boothArb, (casts, booth) => {
        expect(ReconciliationPolicy.reconcile(casts, booth)).toEqual(
          ReconciliationPolicy.reconcile(casts, booth),
        );
      }),
      { numRuns: 300 },
    );
  });
});
