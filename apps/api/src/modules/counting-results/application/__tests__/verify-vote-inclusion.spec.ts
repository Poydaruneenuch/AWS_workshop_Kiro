/**
 * Unit tests — VerifyVoteInclusion use case (US-015).
 *
 * Covers: found (returns recorded/included + counted reflecting publish state,
 * no ballot content); not-found (null proof → NotFoundError); and the counted
 * flag derived from the session state. Runs in the `unit` Vitest project.
 */
import { describe, expect, it } from "vitest";

import { VerifyVoteInclusion } from "../use-cases/verify-vote-inclusion";
import {
  ELECTION,
  FakeVoteInclusionProof,
  InMemoryTallyResultRepository,
  readySession,
} from "./fakes";
import type { VoteInclusionProofView } from "../ports";
import type { TallySession } from "../../domain";

const PROOF: VoteInclusionProofView = {
  root: "root-hex",
  proof: [],
  leafHash: "leaf-hex",
};

function publishedSession(): TallySession {
  const session = readySession(2, 3);
  session.collectShare();
  session.markDecrypted({
    now: new Date("2026-06-25T18:00:00.000Z"),
    pollClosed: true,
    partialsCollected: 2,
    merkleRoot: "root",
  });
  session.markPublished(new Date("2026-06-25T19:00:00.000Z"));
  return session;
}

function makeHarness(proof: VoteInclusionProofView | null, session: TallySession | null) {
  const inclusion = new FakeVoteInclusionProof(proof);
  const results = new InMemoryTallyResultRepository();
  results.setSession(session);
  const verify = new VerifyVoteInclusion({ inclusion, results });
  return { verify, inclusion, results };
}

describe("VerifyVoteInclusion", () => {
  it("returns recorded + included + counted=false when not yet published", async () => {
    const h = makeHarness(PROOF, readySession(2, 3));

    const result = await h.verify.execute({ electionId: ELECTION, trackingId: "vt-a" });

    expect(result.isOk()).toBe(true);
    const data = result.unwrap();
    expect(data.recorded).toBe(true);
    expect(data.included).toBe(true);
    expect(data.counted).toBe(false);
    expect(data.inclusionProof).toEqual(PROOF);
    // No ballot content leaks — only hashes + the opaque proof.
    expect(Object.keys(data.inclusionProof).sort()).toEqual(["leafHash", "proof", "root"]);
  });

  it("reports counted=true once the results are published", async () => {
    const h = makeHarness(PROOF, publishedSession());

    const data = (await h.verify.execute({ electionId: ELECTION, trackingId: "vt-a" })).unwrap();

    expect(data.counted).toBe(true);
  });

  it("returns NotFoundError when the tracking id is not in the log", async () => {
    const h = makeHarness(null, publishedSession());

    const result = await h.verify.execute({ electionId: ELECTION, trackingId: "missing" });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().constructor.name).toBe("NotFoundError");
  });
});
