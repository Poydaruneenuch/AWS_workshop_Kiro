/**
 * Unit tests — TallyVotes use case (US-013 / US-014; P-CR1/P-CR2/P-CR3/P-CR4).
 *
 * Covers: the happy path (aggregate → threshold-decrypt → persist → publish →
 * audit) producing correct per-candidate totals + turnout / no-vote; the
 * poll-open rejection (fail-closed, P-CR3 spirit); threshold-not-met rejection
 * (P-CR1); session-missing + key-unavailable fail-closed paths; and DLEQ
 * soundness (a tampered share public → InvalidDleqProofError, P-CR4). Runs in
 * the `unit` Vitest project (no IO).
 */
import { describe, expect, it } from "vitest";

import { TallyVotes } from "../use-cases/tally-votes";
import {
  buildColumns,
  buildRecords,
  buildSubmission,
  buildThresholdKey,
  ELECTION,
  FakeClock,
  FakeElectionConfigQuery,
  FakeElectionKeyLifecycle,
  FakeEncryptedVoteReader,
  InMemoryKeyShareRepository,
  InMemoryTallyResultRepository,
  RecordingAuditWriter,
  RecordingEventBus,
  readySession,
} from "./fakes";
import { BALLOTS, CANDIDATES_BY_DISTRICT, RACE_CONFIG } from "./scenario";
import type { PollStatusView } from "../ports";

const CLOSED: PollStatusView = { isVotingOpen: false, isClosed: true };
const OPEN: PollStatusView = { isVotingOpen: true, isClosed: false };

function makeHarness(options: { status?: PollStatusView; trustees?: number; keyAvailable?: boolean } = {}) {
  const k = 2;
  const n = 3;
  const key = buildThresholdKey(k, n);
  const records = buildRecords(key.pk, BALLOTS);
  const columns = buildColumns(records, RACE_CONFIG);

  const results = new InMemoryTallyResultRepository();
  const session = readySession(k, n);
  session.collectShare(); // READY → COLLECTING_SHARES (shares arrived).
  results.setSession(session);

  const keyShares = new InMemoryKeyShareRepository();
  const trustees = options.trustees ?? k;
  for (let i = 0; i < trustees; i += 1) {
    keyShares.seed(
      buildSubmission(ELECTION, `trustee-${i + 1}`, key.shares[i]!, columns, new Date("2026-06-25T17:00:00.000Z")),
    );
  }

  const voteReader = new FakeEncryptedVoteReader(records);
  const configQuery = new FakeElectionConfigQuery(options.status ?? CLOSED, CANDIDATES_BY_DISTRICT);
  const keyLifecycle = new FakeElectionKeyLifecycle(options.keyAvailable === false ? null : key.view);
  const eventBus = new RecordingEventBus();
  const auditWriter = new RecordingAuditWriter();
  const clock = new FakeClock();

  const tally = new TallyVotes({
    results,
    keyShares,
    voteReader,
    configQuery,
    keyLifecycle,
    eventBus,
    auditWriter,
    clock,
  });
  return { tally, results, keyShares, voteReader, configQuery, keyLifecycle, eventBus, auditWriter, clock, key, columns };
}

describe("TallyVotes", () => {
  it("aggregates, threshold-decrypts, persists, publishes, and audits the correct tally", async () => {
    const h = makeHarness();

    const result = await h.tally.execute({ electionId: ELECTION });

    expect(result.isOk()).toBe(true);
    const data = result.unwrap();
    expect(data.state).toBe("DECRYPTED");

    // Governor: G1 = 2, G2 = 1, no-vote = 1, turnout = 4.
    const gov = new Map(data.governor.candidates.map((c) => [c.candidateId, c.count]));
    expect(gov.get("G1")).toBe(2);
    expect(gov.get("G2")).toBe(1);
    expect(data.governor.noVote).toBe(1);
    expect(data.governor.turnout).toBe(4);
    expect([...gov.values()].reduce((a, b) => a + b, 0) + data.governor.noVote).toBe(4);

    // Council BKK-01: C11 = 1, C12 = 1, no-vote = 0. BKK-02: C21 = 1, C22 = 0, no-vote = 1.
    const byDistrict = new Map(data.districts.map((d) => [d.districtCode, d]));
    const d1 = byDistrict.get("BKK-01")!;
    const d1Counts = new Map(d1.candidates.map((c) => [c.candidateId, c.count]));
    expect(d1Counts.get("C11")).toBe(1);
    expect(d1Counts.get("C12")).toBe(1);
    expect(d1.noVote).toBe(0);

    const d2 = byDistrict.get("BKK-02")!;
    const d2Counts = new Map(d2.candidates.map((c) => [c.candidateId, c.count]));
    expect(d2Counts.get("C21")).toBe(1);
    expect(d2Counts.get("C22")).toBe(0);
    expect(d2.noVote).toBe(1);
    expect(data.districtsTallied).toBe(2);

    // Persistence + side effects exactly once.
    expect(h.results.decryptedSaves).toBe(1);
    expect(h.eventBus.names()).toEqual(["counting.votes.tallied"]);
    expect(h.auditWriter.actions()).toEqual(["VotesTallied"]);
  });

  it("enriches per-candidate views with number and name from the config", async () => {
    const h = makeHarness();
    const data = (await h.tally.execute({ electionId: ELECTION })).unwrap();
    const g1 = data.governor.candidates.find((c) => c.candidateId === "G1")!;
    expect(g1.number).toBe(1);
    expect(g1.name).toBe("G1");
  });

  it("rejects when the poll is still open and performs no side effects (P-CR3)", async () => {
    const h = makeHarness({ status: OPEN });

    const result = await h.tally.execute({ electionId: ELECTION });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().constructor.name).toBe("ClosedPollRequiredError");
    expect(h.results.decryptedSaves).toBe(0);
    expect(h.eventBus.published).toHaveLength(0);
    expect(h.auditWriter.records).toHaveLength(0);
  });

  it("rejects with ThresholdNotMetError when fewer than k trustees submitted (P-CR1)", async () => {
    const h = makeHarness({ trustees: 1 });

    const result = await h.tally.execute({ electionId: ELECTION });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().constructor.name).toBe("ThresholdNotMetError");
    expect(h.results.decryptedSaves).toBe(0);
    expect(h.eventBus.published).toHaveLength(0);
  });

  it("fails closed with NotFoundError when no tally session exists", async () => {
    const h = makeHarness();
    h.results.setSession(null);

    const result = await h.tally.execute({ electionId: ELECTION });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().constructor.name).toBe("NotFoundError");
  });

  it("fails closed with ThresholdKeyUnavailableError when no key is published", async () => {
    const h = makeHarness({ keyAvailable: false });

    const result = await h.tally.execute({ electionId: ELECTION });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().constructor.name).toBe("ThresholdKeyUnavailableError");
    expect(result.unwrapErr().code).toBe("DEPENDENCY_UNAVAILABLE");
  });

  it("rejects with InvalidDleqProofError when a published share public is tampered (P-CR4)", async () => {
    const h = makeHarness();
    // Swap two share publics so the DLEQ verification fails for those indices.
    const indices = [...h.key.sharePublics.keys()];
    const tampered = new Map(h.key.sharePublics);
    tampered.set(indices[0]!, h.key.sharePublics.get(indices[1]!)!);
    const badKey = { ...h.key.view, sharePublics: tampered };
    h.keyLifecycle.setUnavailable();
    const lifecycle = new FakeElectionKeyLifecycle(badKey);
    const tally = new TallyVotes({
      results: h.results,
      keyShares: h.keyShares,
      voteReader: h.voteReader,
      configQuery: h.configQuery,
      keyLifecycle: lifecycle,
      eventBus: h.eventBus,
      auditWriter: h.auditWriter,
      clock: h.clock,
    });

    const result = await tally.execute({ electionId: ELECTION });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().constructor.name).toBe("InvalidDleqProofError");
    expect(h.results.decryptedSaves).toBe(0);
  });

  it("keeps the published event identity-free ({ electionId, talliedAt } only)", async () => {
    const h = makeHarness();
    await h.tally.execute({ electionId: ELECTION });
    const event = h.eventBus.published[0]!;
    expect(event.eventName).toBe("counting.votes.tallied");
    expect(Object.keys(event.payload as object).sort()).toEqual(["electionId", "talliedAt"]);
  });
});
