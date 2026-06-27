/**
 * Unit tests — GetResults use case + TallyResultsQuery port (US-014).
 *
 * Covers: published (returns the identity-free view through the full tally →
 * publish flow) and not-published (null → ResultsNotPublishedError, fail-closed).
 * Also checks the provided TallyResultsQuery delegates to the repository. Runs in
 * the `unit` Vitest project.
 */
import { describe, expect, it } from "vitest";

import { GetResults } from "../use-cases/get-results";
import { PublishResults } from "../use-cases/publish-results";
import { TallyVotes } from "../use-cases/tally-votes";
import { TallyResultsQuery } from "../results-query";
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

/** Runs the full tally → publish flow against one shared results repository. */
async function publishedRepo(): Promise<InMemoryTallyResultRepository> {
  const k = 2;
  const n = 3;
  const key = buildThresholdKey(k, n);
  const records = buildRecords(key.pk, BALLOTS);
  const columns = buildColumns(records, RACE_CONFIG);

  const results = new InMemoryTallyResultRepository();
  const session = readySession(k, n);
  session.collectShare();
  results.setSession(session);

  const keyShares = new InMemoryKeyShareRepository();
  for (let i = 0; i < k; i += 1) {
    keyShares.seed(buildSubmission(ELECTION, `trustee-${i + 1}`, key.shares[i]!, columns, new Date("2026-06-25T17:00:00.000Z")));
  }

  const deps = {
    results,
    keyShares,
    voteReader: new FakeEncryptedVoteReader(records),
    configQuery: new FakeElectionConfigQuery(CLOSED, CANDIDATES_BY_DISTRICT),
    keyLifecycle: new FakeElectionKeyLifecycle(key.view),
    eventBus: new RecordingEventBus(),
    auditWriter: new RecordingAuditWriter(),
    clock: new FakeClock(),
  };
  const tallied = await new TallyVotes(deps).execute({ electionId: ELECTION });
  if (tallied.isErr()) {
    throw tallied.unwrapErr();
  }
  const published = await new PublishResults({
    results,
    eventBus: deps.eventBus,
    auditWriter: deps.auditWriter,
    clock: deps.clock,
  }).execute({ electionId: ELECTION });
  if (published.isErr()) {
    throw published.unwrapErr();
  }
  return results;
}

describe("GetResults", () => {
  it("returns the published identity-free results once published", async () => {
    const results = await publishedRepo();
    const getResults = new GetResults({ results });

    const result = await getResults.execute({ electionId: ELECTION });

    expect(result.isOk()).toBe(true);
    const view = result.unwrap();
    expect(view.electionId).toBe(ELECTION);
    expect(view.governor.turnout).toBe(4);
    expect(view.governor.noVote).toBe(1);
    const gov = new Map(view.governor.candidates.map((c) => [c.candidateId, c.count]));
    expect(gov.get("G1")).toBe(2);
    expect(gov.get("G2")).toBe(1);
    expect(view.districts).toHaveLength(2);
    expect(view.verification.merkleRoot).toBe("merkle-root-hex");
  });

  it("fails closed with ResultsNotPublishedError when not published", async () => {
    const results = new InMemoryTallyResultRepository();
    results.setSession(readySession(2, 3)); // never published
    const getResults = new GetResults({ results });

    const result = await getResults.execute({ electionId: ELECTION });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().constructor.name).toBe("ResultsNotPublishedError");
    expect(result.unwrapErr().code).toBe("NOT_FOUND");
  });
});

describe("TallyResultsQuery (provided ResultsQueryPort)", () => {
  it("delegates to the repository's findPublishedResults", async () => {
    const results = await publishedRepo();
    const query = new TallyResultsQuery(results);

    const view = await query.getPublishedResults(ELECTION);

    expect(view).not.toBeNull();
    expect(view?.electionId).toBe(ELECTION);
  });

  it("returns null when results are not published (fail-closed)", async () => {
    const results = new InMemoryTallyResultRepository();
    results.setSession(readySession(2, 3));
    const query = new TallyResultsQuery(results);

    expect(await query.getPublishedResults(ELECTION)).toBeNull();
  });
});
