/**
 * Unit tests — GetInclusionProof use case (enables US-015).
 *
 * Covers: producing a verifiable inclusion proof (root + path + leafHash that
 * the domain chain accepts), the not-found path (NotFoundError), and secrecy
 * (the proof reveals only hashes + the opaque token, never ballot content).
 * Runs in the `unit` Vitest project (no IO).
 */
import { describe, expect, it } from "vitest";

import { GetInclusionProof } from "../index";
import { ImmutableLogChain } from "../../domain";
import { InMemoryEncryptedVoteLog } from "./fakes";
import { appendVotes } from "./log-fixtures";

const ELECTION = "election-1";

async function makeHarness(tokens: string[]) {
  const voteLog = new InMemoryEncryptedVoteLog();
  await appendVotes(voteLog, tokens);
  const useCase = new GetInclusionProof({ voteLog });
  return { useCase, voteLog };
}

describe("GetInclusionProof", () => {
  it("returns a proof the domain chain verifies against the current root", async () => {
    const h = await makeHarness(["vt-1", "vt-2", "vt-3", "vt-4"]);

    const result = await h.useCase.execute({ electionId: ELECTION, voteToken: "vt-3" });

    expect(result.isOk()).toBe(true);
    const { root, proof, leafHash } = result.unwrap();
    expect(ImmutableLogChain.verifyInclusion(leafHash, proof, root)).toBe(true);
  });

  it("returns NotFoundError for an unknown voteToken", async () => {
    const h = await makeHarness(["vt-1"]);

    const result = await h.useCase.execute({ electionId: ELECTION, voteToken: "missing" });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("NOT_FOUND");
  });

  it("returns NotFoundError when the log is empty", async () => {
    const h = await makeHarness([]);

    const result = await h.useCase.execute({ electionId: ELECTION, voteToken: "vt-1" });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().code).toBe("NOT_FOUND");
  });

  it("reveals only hashes — no ballot content (secrecy)", async () => {
    const h = await makeHarness(["vt-1", "vt-2"]);

    const data = (await h.useCase.execute({ electionId: ELECTION, voteToken: "vt-1" })).unwrap();

    const blob = JSON.stringify(data);
    // The placeholder ciphertext markers must not appear in the proof output.
    expect(blob).not.toContain("g1-vt-1");
    expect(blob).not.toContain("k1-vt-1");
  });
});
