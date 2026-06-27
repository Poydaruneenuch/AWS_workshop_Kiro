/**
 * Cross-unit test (MJ-3, task 5.3) — an indicator-vector-encoded ballot flows
 * end-to-end:
 *
 *   ballot-handoff consumer (indicator mode) → SubmitEncryptedVote (verify +
 *   append) → vote-crypto reader projection → VoteCryptoEncryptedVoteReaderBinding
 *   → counting-results `aggregateEncryptedVotes` → threshold decrypt
 *
 * and yields the CORRECT per-candidate totals. The encryption key IS the
 * threshold public key, so the homomorphically-combined per-candidate columns
 * threshold-decrypt to the expected vote counts (P-CR2). Framework-free; uses
 * real `@election/crypto` threshold primitives. Runs in the `unit` project.
 */
import { partialDecrypt, type PartialDecryption } from "@election/crypto";
import { describe, expect, it } from "vitest";

import { ThresholdCombiner } from "../../domain";
import {
  aggregateEncryptedVotes,
  type RaceConfig,
} from "../../application/support/tally-aggregation";
import {
  ELECTION,
  buildThresholdKey,
} from "../../application/__tests__/fakes";
import {
  FakeClock as VcClock,
  InMemoryEncryptedVoteLog,
  RecordingAuditWriter as VcAudit,
  RecordingEventBus as VcBus,
} from "../../../vote-crypto/application/__tests__/fakes";
import {
  SubmitEncryptedVote,
  type ElectionKeyProviderPort,
  type ElectionPublicKeyView,
  type EncryptedVoteReaderPort as VcReaderPort,
  type EncryptedVoteReaderRecord as VcReaderRecord,
} from "../../../vote-crypto/application";
import {
  VoteCryptoBallotConfirmationConsumer,
  type CandidateOrderingPort,
  type DistrictCandidateOrdering,
} from "../../../vote-crypto/infrastructure/ballot-handoff";
import type { EncryptedVote } from "../../../vote-crypto/domain";
import { BallotKind } from "../../../ballot-voting/domain";
import type { BallotChoice, SealedBallot } from "../../../ballot-voting/application/ports";
import { VoteCryptoEncryptedVoteReaderBinding } from "./vote-crypto-encrypted-vote-reader.binding";

const DISTRICT = "BKK-01";
const GOV_ORDER = ["g1", "g2", "g3"];
const COUNCIL_ORDER = ["c1", "c2", "c3"];
const PEPPER = new TextEncoder().encode("indicator-flow-pepper");
const K = 2;
const N = 3;

/** Key provider returning the THRESHOLD public key (so tally can decrypt it). */
class ThresholdKeyProvider implements ElectionKeyProviderPort {
  constructor(private readonly publicKeyHex: string) {}

  async getElectionPublicKey(electionId: string): Promise<ElectionPublicKeyView | null> {
    return {
      electionId,
      publicKeyHex: this.publicKeyHex,
      scheme: "exponential-elgamal",
      curve: "secp256k1",
    };
  }
}

/** Fixed candidate ordering for the district. */
class FixedOrdering implements CandidateOrderingPort {
  async getOrdering(_districtCode: string): Promise<DistrictCandidateOrdering> {
    return { governorCandidateIds: GOV_ORDER, councilCandidateIds: COUNCIL_ORDER };
  }
}

/** In-memory vote-crypto reader projecting stored EncryptedVotes into records. */
class InMemoryVcReader implements VcReaderPort {
  constructor(private readonly votes: readonly EncryptedVote[]) {}

  async listEncryptedVotes(): Promise<VcReaderRecord[]> {
    return this.votes.map((vote) => {
      const c = vote.ciphertext.toJSON();
      const p = vote.proof.toJSON();
      return {
        voteToken: vote.voteToken.value,
        districtCode: vote.districtCode,
        ciphertext: {
          governor: Array.isArray(c.governor) ? c.governor : [c.governor],
          council: c.council,
        },
        proof: {
          governor: Array.isArray(p.governor) ? p.governor : [p.governor],
          council: p.council,
        },
      };
    });
  }

  async getMerkleRoot(): Promise<string> {
    return "merkle-root-hex";
  }
}

const sealed = (sessionId: string, choices: BallotChoice[]): SealedBallot => ({
  ballotSessionId: sessionId,
  electionId: ELECTION,
  districtCode: DISTRICT,
  choices,
  sealedAt: "2026-06-25T03:00:00.000Z",
});

const govChoice = (ids: string[]): BallotChoice => ({
  kind: BallotKind.GOVERNOR,
  candidateIds: ids,
  noVote: ids.length === 0,
});
const councilChoice = (ids: string[]): BallotChoice => ({
  kind: BallotKind.COUNCIL,
  candidateIds: ids,
  noVote: ids.length === 0,
});

/** Threshold-decrypts each aggregated column to its integer total (k partials). */
describe("MJ-3 indicator-vector tally flow (submit → reader → aggregate → decrypt)", () => {
  it("recovers the correct per-candidate totals from indicator-vector ballots", async () => {
    const fixture = buildThresholdKey(K, N, ELECTION);
    const keyProvider = new ThresholdKeyProvider(fixture.view.publicKeyHex);
    const log = new InMemoryEncryptedVoteLog();
    const submit = new SubmitEncryptedVote({
      keyProvider,
      voteLog: log,
      eventBus: new VcBus(),
      auditWriter: new VcAudit(),
      clock: new VcClock(),
    });
    const consumer = new VoteCryptoBallotConfirmationConsumer({
      submitEncryptedVote: submit,
      keyProvider,
      pepper: PEPPER,
      indicatorVector: true,
      candidateOrdering: new FixedOrdering(),
    });

    // Three ballots with known selections.
    const ballots: Array<{ session: string; gov: string[]; council: string[] }> = [
      { session: "s1", gov: ["g1"], council: ["c1", "c2"] },
      { session: "s2", gov: ["g1"], council: ["c1"] },
      { session: "s3", gov: ["g2"], council: ["c3"] },
    ];

    const votes: EncryptedVote[] = [];
    for (const b of ballots) {
      const result = await consumer.acceptConfirmedBallot(
        sealed(b.session, [govChoice(b.gov), councilChoice(b.council)]),
      );
      const trackingId = (result as { trackingId: string }).trackingId;
      const vote = await log.findByVoteToken(trackingId);
      expect(vote).not.toBeNull();
      votes.push(vote!);
    }

    // Read back through the cross-unit binding into counting-results' shape.
    const binding = new VoteCryptoEncryptedVoteReaderBinding(new InMemoryVcReader(votes));
    const records = await binding.listEncryptedVotes(ELECTION);
    expect(records).toHaveLength(3);

    // Aggregate into canonical per-candidate columns.
    const config: RaceConfig = {
      governorCandidateIds: GOV_ORDER,
      councilCandidateIdsByDistrict: new Map([[DISTRICT, COUNCIL_ORDER]]),
    };
    const aggregated = aggregateEncryptedVotes(records, config);
    expect(aggregated.turnout).toBe(3);

    // Threshold-decrypt each column with k trustee partials and assert totals.
    const shares = fixture.shares.slice(0, K);
    const totals = new Map<string, number>();
    for (const column of aggregated.columns) {
      const partials: PartialDecryption[] = shares.map((share) =>
        partialDecrypt(share, column.ciphertext.c1),
      );
      const recovered = ThresholdCombiner.recover(column.ciphertext, partials, K, {
        sharePublics: fixture.sharePublics,
      });
      expect(recovered.isOk()).toBe(true);
      totals.set(`${column.raceRef}:${column.candidateId}`, recovered.unwrap());
    }

    // Governor: g1=2, g2=1, g3=0.
    expect(totals.get("GOVERNOR:g1")).toBe(2);
    expect(totals.get("GOVERNOR:g2")).toBe(1);
    expect(totals.get("GOVERNOR:g3")).toBe(0);
    // Council (BKK-01): c1=2, c2=1, c3=1.
    expect(totals.get(`COUNCIL:${DISTRICT}:c1`)).toBe(2);
    expect(totals.get(`COUNCIL:${DISTRICT}:c2`)).toBe(1);
    expect(totals.get(`COUNCIL:${DISTRICT}:c3`)).toBe(1);
  });
});
