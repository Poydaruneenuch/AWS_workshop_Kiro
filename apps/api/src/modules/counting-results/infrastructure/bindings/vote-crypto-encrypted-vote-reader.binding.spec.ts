/**
 * Contract test — {@link VoteCryptoEncryptedVoteReaderBinding}.
 *
 * Verifies the binding faithfully re-projects vote-crypto's indicator-vector
 * reader records (governor + council as `CiphertextHex[]`) into
 * counting-results' record shape, makes defensive copies (no shared array refs),
 * introduces no identity, and passes the Merkle root through. Uses a framework-
 * free fake of the upstream vote-crypto reader port. Runs in the `unit` project.
 */
import { describe, expect, it } from "vitest";

import type {
  EncryptedVoteReaderPort as VoteCryptoEncryptedVoteReaderPort,
  EncryptedVoteReaderRecord as VoteCryptoEncryptedVoteReaderRecord,
} from "../../../vote-crypto/application";
import { VoteCryptoEncryptedVoteReaderBinding } from "./vote-crypto-encrypted-vote-reader.binding";

const ct = (n: number): { c1: string; c2: string } => ({ c1: `c1-${n}`, c2: `c2-${n}` });
const proof = (n: number): { challenges: string[]; responses: string[] } => ({
  challenges: [`ch-${n}`],
  responses: [`re-${n}`],
});

/** Configurable fake of vote-crypto's provided EncryptedVoteReaderPort. */
class FakeVoteCryptoReader implements VoteCryptoEncryptedVoteReaderPort {
  constructor(
    private readonly records: VoteCryptoEncryptedVoteReaderRecord[],
    private readonly root = "merkle-root-hex",
  ) {}

  async listEncryptedVotes(): Promise<VoteCryptoEncryptedVoteReaderRecord[]> {
    return this.records;
  }

  async getMerkleRoot(): Promise<string> {
    return this.root;
  }
}

describe("VoteCryptoEncryptedVoteReaderBinding", () => {
  const sampleRecord: VoteCryptoEncryptedVoteReaderRecord = {
    voteToken: "vt-1",
    districtCode: "BKK-01",
    ciphertext: { governor: [ct(0), ct(1)], council: [ct(2), ct(3), ct(4)] },
    proof: { governor: [proof(0), proof(1)], council: [proof(2), proof(3), proof(4)] },
  };

  it("maps the indicator-vector reader records into counting-results' shape", async () => {
    const binding = new VoteCryptoEncryptedVoteReaderBinding(
      new FakeVoteCryptoReader([sampleRecord]),
    );

    const records = await binding.listEncryptedVotes("election-1");

    expect(records).toHaveLength(1);
    expect(records[0]).toEqual({
      voteToken: "vt-1",
      districtCode: "BKK-01",
      ciphertext: { governor: [ct(0), ct(1)], council: [ct(2), ct(3), ct(4)] },
      proof: { governor: [proof(0), proof(1)], council: [proof(2), proof(3), proof(4)] },
    });
  });

  it("makes defensive array copies (does not share the upstream arrays)", async () => {
    const binding = new VoteCryptoEncryptedVoteReaderBinding(
      new FakeVoteCryptoReader([sampleRecord]),
    );

    const records = await binding.listEncryptedVotes("election-1");

    expect(records[0]!.ciphertext.governor).not.toBe(sampleRecord.ciphertext.governor);
    expect(records[0]!.ciphertext.council).not.toBe(sampleRecord.ciphertext.council);
    expect(records[0]!.proof.governor).not.toBe(sampleRecord.proof.governor);
  });

  it("introduces no identity field in the projected record", async () => {
    const binding = new VoteCryptoEncryptedVoteReaderBinding(
      new FakeVoteCryptoReader([sampleRecord]),
    );

    const records = await binding.listEncryptedVotes("election-1");
    const keys = Object.keys(records[0]!).sort();
    expect(keys).toEqual(["ciphertext", "districtCode", "proof", "voteToken"]);
  });

  it("passes the Merkle root through unchanged", async () => {
    const binding = new VoteCryptoEncryptedVoteReaderBinding(
      new FakeVoteCryptoReader([], "abc123"),
    );

    expect(await binding.getMerkleRoot("election-1")).toBe("abc123");
  });
});
