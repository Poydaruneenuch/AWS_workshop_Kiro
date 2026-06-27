/**
 * Contract / behaviour tests (task 4.2) — {@link NoopBallotConfirmationConsumer}.
 *
 * Verifies the stub honours the {@link BallotConfirmationConsumerPort} contract
 * (accepts + resolves), stays a true no-op (no throw, idempotent under
 * redelivery), and upholds ballot secrecy (P-BV3): it logs only non-secret
 * routing metadata and NEVER the sealed `choices` / candidate ids.
 */
import { describe, expect, it, vi } from "vitest";

import { BallotKind } from "../../domain";
import type { SealedBallot } from "../../application/ports";
import {
  type BallotHandoffLogger,
  NoopBallotConfirmationConsumer,
} from "./noop-ballot-confirmation-consumer";

const CANDIDATE_ID = "cand-secret-007";

const sealedOf = (overrides: Partial<SealedBallot> = {}): SealedBallot => ({
  ballotSessionId: "session-001",
  electionId: "election-bkk-2026",
  districtCode: "BKK-05",
  choices: [
    { kind: BallotKind.GOVERNOR, candidateIds: [CANDIDATE_ID], noVote: false },
    { kind: BallotKind.COUNCIL, candidateIds: ["cand-c-1"], noVote: false },
  ],
  sealedAt: "2026-06-25T03:10:00.000Z",
  ...overrides,
});

describe("NoopBallotConfirmationConsumer", () => {
  it("accepts a confirmed sealed ballot and resolves (no-op)", async () => {
    const consumer = new NoopBallotConfirmationConsumer();

    await expect(consumer.acceptConfirmedBallot(sealedOf())).resolves.toBeUndefined();
  });

  it("is idempotent under at-least-once redelivery", async () => {
    const consumer = new NoopBallotConfirmationConsumer();
    const sealed = sealedOf();

    await consumer.acceptConfirmedBallot(sealed);
    await expect(consumer.acceptConfirmedBallot(sealed)).resolves.toBeUndefined();
  });

  it("logs only non-secret routing metadata — never the choices (P-BV3)", async () => {
    const info = vi.fn();
    const logger: BallotHandoffLogger = { info };
    const consumer = new NoopBallotConfirmationConsumer({ logger });

    await consumer.acceptConfirmedBallot(sealedOf());

    expect(info).toHaveBeenCalledTimes(1);
    const [, context] = info.mock.calls[0];
    expect(context).toEqual({
      ballotSessionId: "session-001",
      electionId: "election-bkk-2026",
      districtCode: "BKK-05",
      sealedAt: "2026-06-25T03:10:00.000Z",
    });
    expect(context).not.toHaveProperty("choices");

    // Secrecy: the candidate id (vote content) must not appear anywhere logged.
    const serialised = JSON.stringify(info.mock.calls);
    expect(serialised).not.toContain(CANDIDATE_ID);
    expect(serialised).not.toContain("GOVERNOR");
  });

  it("works silently without a logger", async () => {
    const consumer = new NoopBallotConfirmationConsumer();

    await expect(consumer.acceptConfirmedBallot(sealedOf())).resolves.toBeUndefined();
  });
});
