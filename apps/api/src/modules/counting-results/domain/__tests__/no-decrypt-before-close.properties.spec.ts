import { describe, it, expect } from "vitest";
import fc from "fast-check";

import { canDecrypt } from "../services/decryption-guard";
import { TallySession } from "../tally-session";
import { TallySessionState } from "../tally-session-state";
import { ClosedPollRequiredError, ThresholdNotMetError } from "../errors";
import { Threshold } from "../value-objects/threshold";

/**
 * P-CR3 — No-decrypt-before-close + threshold (correctness.md, US-013.1 /
 * US-013.3). `canDecrypt` is true IFF `pollClosed && partials >= k` over random
 * inputs; and a `TallySession` rejects `markDecrypted` (fail-closed) whenever
 * the guard is false.
 *
 * Pure domain logic only — no DB / network. 300 runs.
 */

const NOW = new Date("2026-06-25T18:00:00.000Z");

function freshCollectingSession(k: number, n: number): TallySession {
  const threshold = Threshold.create(k, n).unwrap();
  const session = TallySession.ready({
    id: "ts-1",
    electionId: "election-1",
    threshold,
    createdAt: new Date("2026-06-25T00:00:00.000Z"),
  });
  session.collectShare(); // READY → COLLECTING_SHARES (decrypt-eligible state)
  return session;
}

describe("P-CR3: canDecrypt is true IFF pollClosed && partials >= k", () => {
  it("matches the boolean predicate over random inputs", () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.integer({ min: 0, max: 6 }),
        fc.integer({ min: 1, max: 5 }),
        (pollClosed, partialsCollected, threshold) => {
          expect(canDecrypt({ pollClosed, partialsCollected, threshold })).toBe(
            pollClosed && partialsCollected >= threshold,
          );
        },
      ),
      { numRuns: 300 },
    );
  });
});

describe("P-CR3: TallySession.markDecrypted enforces the guard (fail-closed)", () => {
  it("decrypts iff guard true; otherwise rejects with the right error and no state change", () => {
    fc.assert(
      fc.property(
        fc.boolean(),
        fc.integer({ min: 0, max: 6 }),
        fc.integer({ min: 1, max: 5 }),
        fc.integer({ min: 0, max: 3 }),
        (pollClosed, partialsCollected, k, extra) => {
          const n = k + extra;
          const session = freshCollectingSession(k, n);
          const guard = pollClosed && partialsCollected >= k;

          expect(session.canDecrypt({ pollClosed, partialsCollected })).toBe(guard);

          const result = session.markDecrypted({ now: NOW, pollClosed, partialsCollected });

          if (guard) {
            expect(result.isOk()).toBe(true);
            expect(session.state).toBe(TallySessionState.DECRYPTED);
            expect(session.decryptedAt).toEqual(NOW);
          } else {
            expect(result.isErr()).toBe(true);
            // poll-open dominates threshold in the error taxonomy.
            if (!pollClosed) {
              expect(result.unwrapErr()).toBeInstanceOf(ClosedPollRequiredError);
            } else {
              expect(result.unwrapErr()).toBeInstanceOf(ThresholdNotMetError);
            }
            expect(session.state).toBe(TallySessionState.COLLECTING_SHARES); // no regression / no advance
            expect(session.decryptedAt).toBeNull();
            expect(session.domainEvents.length).toBe(0); // no counting.votes.tallied recorded
          }
        },
      ),
      { numRuns: 300 },
    );
  });
});
