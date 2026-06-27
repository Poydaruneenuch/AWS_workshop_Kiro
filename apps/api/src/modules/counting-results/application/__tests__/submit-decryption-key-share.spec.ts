/**
 * Unit tests — SubmitDecryptionKeyShare use case (US-013.2; P-CR4 / idempotency).
 *
 * Covers: the happy path (verify every DLEQ → store → advance session → audit);
 * DLEQ verification fail-closed (tampered partial → InvalidDleqProofError, no
 * store / no audit); idempotent replay (same trustee → no second store / audit /
 * session save); and key-unavailable fail-closed. Runs in the `unit` Vitest
 * project (no IO).
 */
import { describe, expect, it } from "vitest";

import { SubmitDecryptionKeyShare } from "../use-cases/submit-decryption-key-share";
import {
  buildColumns,
  buildRecords,
  buildSubmitPartials,
  buildThresholdKey,
  ELECTION,
  FakeClock,
  FakeElectionKeyLifecycle,
  InMemoryKeyShareRepository,
  InMemoryTallyResultRepository,
  RecordingAuditWriter,
  readySession,
} from "./fakes";
import { BALLOTS, RACE_CONFIG } from "./scenario";
import type { SubmitKeySharePartial } from "../use-cases/submit-decryption-key-share";

function makeHarness(options: { keyAvailable?: boolean } = {}) {
  const k = 2;
  const n = 3;
  const key = buildThresholdKey(k, n);
  const records = buildRecords(key.pk, BALLOTS);
  const columns = buildColumns(records, RACE_CONFIG);

  const results = new InMemoryTallyResultRepository();
  results.setSession(readySession(k, n));

  const keyShares = new InMemoryKeyShareRepository();
  const keyLifecycle = new FakeElectionKeyLifecycle(options.keyAvailable === false ? null : key.view);
  const auditWriter = new RecordingAuditWriter();
  const clock = new FakeClock();

  const submit = new SubmitDecryptionKeyShare({ results, keyShares, keyLifecycle, auditWriter, clock });
  return { submit, results, keyShares, keyLifecycle, auditWriter, clock, key, columns };
}

function partialsFor(h: ReturnType<typeof makeHarness>, shareIndex: number): SubmitKeySharePartial[] {
  return buildSubmitPartials(h.key.shares[shareIndex]!, h.columns);
}

describe("SubmitDecryptionKeyShare", () => {
  it("verifies every DLEQ proof, stores, advances the session, and audits", async () => {
    const h = makeHarness();

    const result = await h.submit.execute({
      electionId: ELECTION,
      trusteeId: "trustee-1",
      partials: partialsFor(h, 0),
    });

    expect(result.isOk()).toBe(true);
    const data = result.unwrap();
    expect(data.received).toBe(true);
    expect(data.idempotent).toBe(false);
    expect(data.collected).toBe(1);
    expect(data.threshold).toBe(2);

    expect(await h.keyShares.countByElection(ELECTION)).toBe(1);
    expect(h.results.sessionSaves).toBe(1);
    expect(h.auditWriter.actions()).toEqual(["DecryptionKeyShareSubmitted"]);
    // Session advanced to COLLECTING_SHARES.
    const session = await h.results.loadSession(ELECTION);
    expect(session?.state).toBe("COLLECTING_SHARES");
  });

  it("rejects a tampered partial with InvalidDleqProofError and stores nothing (P-CR4)", async () => {
    const h = makeHarness();
    const partials = partialsFor(h, 0);
    // Tamper the DLEQ response of the first partial so verification fails.
    const tampered: SubmitKeySharePartial[] = partials.map((p, i) =>
      i === 0
        ? { ...p, dleq: { challenge: p.dleq.challenge, response: (BigInt(p.dleq.response) + 1n).toString(10) } }
        : p,
    );

    const result = await h.submit.execute({
      electionId: ELECTION,
      trusteeId: "trustee-1",
      partials: tampered,
    });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().constructor.name).toBe("InvalidDleqProofError");
    expect(await h.keyShares.countByElection(ELECTION)).toBe(0);
    expect(h.results.sessionSaves).toBe(0);
    expect(h.auditWriter.records).toHaveLength(0);
  });

  it("is idempotent: replaying the same trustee stores/advances/audits only once", async () => {
    const h = makeHarness();
    const request = {
      electionId: ELECTION,
      trusteeId: "trustee-1",
      partials: partialsFor(h, 0),
    };

    const first = (await h.submit.execute(request)).unwrap();
    const second = (await h.submit.execute(request)).unwrap();

    expect(first.idempotent).toBe(false);
    expect(second.idempotent).toBe(true);
    expect(second.collected).toBe(1);
    expect(await h.keyShares.countByElection(ELECTION)).toBe(1);
    expect(h.results.sessionSaves).toBe(1); // no second save
    expect(h.auditWriter.records).toHaveLength(1); // no second audit
  });

  it("counts distinct trustees as more submit", async () => {
    const h = makeHarness();
    await h.submit.execute({ electionId: ELECTION, trusteeId: "trustee-1", partials: partialsFor(h, 0) });
    const second = (
      await h.submit.execute({ electionId: ELECTION, trusteeId: "trustee-2", partials: partialsFor(h, 1) })
    ).unwrap();
    expect(second.collected).toBe(2);
    expect(second.idempotent).toBe(false);
  });

  it("fails closed with ThresholdKeyUnavailableError when no key is published", async () => {
    const h = makeHarness({ keyAvailable: false });

    const result = await h.submit.execute({
      electionId: ELECTION,
      trusteeId: "trustee-1",
      partials: [],
    });

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().constructor.name).toBe("ThresholdKeyUnavailableError");
    expect(await h.keyShares.countByElection(ELECTION)).toBe(0);
  });
});
