/**
 * Unit tests — AppendBulletinCheckpoint use case (US-011.3).
 *
 * Covers: computing + persisting the Merkle root over the current log (matching
 * the domain chain), the empty-log case (canonical empty root, upToSequence 0),
 * and `upToSequence` tracking the tail. Runs in the `unit` Vitest project (no IO).
 */
import { describe, expect, it } from "vitest";

import { AppendBulletinCheckpoint } from "../index";
import {
  FakeClock,
  InMemoryBulletinCheckpointRepository,
  InMemoryEncryptedVoteLog,
} from "./fakes";
import { appendVotes } from "./log-fixtures";
import { ImmutableLogChain } from "../../domain";

const ELECTION = "election-1";

function makeHarness() {
  const voteLog = new InMemoryEncryptedVoteLog();
  const checkpoints = new InMemoryBulletinCheckpointRepository();
  const clock = new FakeClock();
  const useCase = new AppendBulletinCheckpoint({ voteLog, checkpoints, clock });
  return { useCase, voteLog, checkpoints, clock };
}

describe("AppendBulletinCheckpoint", () => {
  it("publishes the Merkle root over all entries and tracks the tail sequence", async () => {
    const h = makeHarness();
    await appendVotes(h.voteLog, ["vt-1", "vt-2", "vt-3"]);
    const entries = await h.voteLog.listEntries(ELECTION);
    const expectedRoot = ImmutableLogChain.merkleRoot(entries);

    const result = await h.useCase.execute({ electionId: ELECTION });

    expect(result.isOk()).toBe(true);
    const data = result.unwrap();
    expect(data.merkleRoot).toBe(expectedRoot);
    expect(data.upToSequence).toBe("3");

    // Persisted exactly one checkpoint with the same root + sequence.
    expect(h.checkpoints.saved).toHaveLength(1);
    const saved = h.checkpoints.saved[0]!;
    expect(saved.merkleRoot).toBe(expectedRoot);
    expect(saved.upToSequence).toBe(3n);
    expect(saved.electionId).toBe(ELECTION);
  });

  it("handles an empty log: canonical empty root, upToSequence 0", async () => {
    const h = makeHarness();

    const result = await h.useCase.execute({ electionId: ELECTION });

    expect(result.isOk()).toBe(true);
    const data = result.unwrap();
    expect(data.upToSequence).toBe("0");
    expect(data.merkleRoot).toBe(ImmutableLogChain.merkleRoot([]));
    expect(h.checkpoints.saved[0]!.upToSequence).toBe(0n);
  });
});
