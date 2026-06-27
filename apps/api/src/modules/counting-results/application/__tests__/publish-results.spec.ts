/**
 * Unit tests — PublishResults use case (US-014).
 *
 * Covers: the happy path (DECRYPTED → PUBLISHED, save, publish event, audit);
 * rejection from a non-DECRYPTED state (ConflictError — no publish / audit); and
 * the session-missing fail-closed path. Runs in the `unit` Vitest project.
 */
import { describe, expect, it } from "vitest";

import { PublishResults } from "../use-cases/publish-results";
import {
  ELECTION,
  FakeClock,
  InMemoryTallyResultRepository,
  RecordingAuditWriter,
  RecordingEventBus,
  readySession,
} from "./fakes";
import type { TallySession } from "../../domain";

/** Drives a fresh session to DECRYPTED and clears its recorded events. */
function decryptedSession(): TallySession {
  const session = readySession(2, 3);
  session.collectShare();
  const decrypted = session.markDecrypted({
    now: new Date("2026-06-25T18:00:00.000Z"),
    pollClosed: true,
    partialsCollected: 2,
    merkleRoot: "root",
  });
  if (decrypted.isErr()) {
    throw decrypted.unwrapErr();
  }
  session.pullDomainEvents(); // discard counting.votes.tallied
  return session;
}

function makeHarness(session: TallySession | null) {
  const results = new InMemoryTallyResultRepository();
  results.setSession(session);
  const eventBus = new RecordingEventBus();
  const auditWriter = new RecordingAuditWriter();
  const clock = new FakeClock();
  const publish = new PublishResults({ results, eventBus, auditWriter, clock });
  return { publish, results, eventBus, auditWriter, clock };
}

describe("PublishResults", () => {
  it("transitions DECRYPTED → PUBLISHED, saves, publishes, and audits", async () => {
    const h = makeHarness(decryptedSession());

    const result = await h.publish.execute({ electionId: ELECTION });

    expect(result.isOk()).toBe(true);
    const data = result.unwrap();
    expect(data.state).toBe("PUBLISHED");
    expect(typeof data.publishedAt).toBe("string");

    expect(h.results.sessionSaves).toBe(1);
    expect(h.eventBus.names()).toEqual(["counting.results.published"]);
    expect(h.auditWriter.actions()).toEqual(["ResultsPublished"]);
  });

  it("keeps the published event identity-free ({ electionId, publishedAt } only)", async () => {
    const h = makeHarness(decryptedSession());
    await h.publish.execute({ electionId: ELECTION });
    const event = h.eventBus.published[0]!;
    expect(Object.keys(event.payload as object).sort()).toEqual(["electionId", "publishedAt"]);
  });

  it("rejects publishing from a non-DECRYPTED state (ConflictError)", async () => {
    const h = makeHarness(readySession(2, 3)); // still READY

    const result = await h.publish.execute({ electionId: ELECTION });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().constructor.name).toBe("ConflictError");
    expect(h.eventBus.published).toHaveLength(0);
    expect(h.auditWriter.records).toHaveLength(0);
  });

  it("fails closed with NotFoundError when no session exists", async () => {
    const h = makeHarness(null);

    const result = await h.publish.execute({ electionId: ELECTION });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().constructor.name).toBe("NotFoundError");
  });
});
