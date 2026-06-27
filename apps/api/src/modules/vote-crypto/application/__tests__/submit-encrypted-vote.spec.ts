/**
 * Unit tests — SubmitEncryptedVote use case (US-011/US-012; P-VC1/P-VC4/D3-7).
 *
 * Covers: the happy path (verify → atomic append → publish → audit), the
 * proof-rejection path (fail-closed, no append/publish), idempotent replay
 * (appendAtomic inserted=false → no second publish/audit), key-unavailable
 * (fail closed), and unlinkability (no identity / ciphertext in event or audit).
 * Runs in the `unit` Vitest project (no IO).
 */
import { describe, expect, it } from "vitest";

import { SubmitEncryptedVote } from "../index";
import type { SubmitEncryptedVoteRequest } from "../index";
import {
  ALLOWED_BINARY,
  FakeClock,
  FakeElectionKeyProvider,
  InMemoryEncryptedVoteLog,
  RecordingAuditWriter,
  RecordingEventBus,
  testElectionKey,
  validComponent,
} from "./fakes";

const ELECTION = "election-1";
const DISTRICT = "BKK-01";

function makeHarness(keyAvailable = true) {
  const keyProvider = new FakeElectionKeyProvider(keyAvailable ? testElectionKey(ELECTION) : null);
  const voteLog = new InMemoryEncryptedVoteLog();
  const eventBus = new RecordingEventBus();
  const auditWriter = new RecordingAuditWriter();
  const clock = new FakeClock();
  const submit = new SubmitEncryptedVote({ keyProvider, voteLog, eventBus, auditWriter, clock });
  return { submit, keyProvider, voteLog, eventBus, auditWriter, clock };
}

function validRequest(voteToken = "vt-1"): SubmitEncryptedVoteRequest {
  const governor = validComponent(1);
  const councilA = validComponent(1);
  const councilB = validComponent(0);
  return {
    voteToken,
    electionId: ELECTION,
    districtCode: DISTRICT,
    ciphertext: {
      governor: governor.ciphertext,
      council: [councilA.ciphertext, councilB.ciphertext],
    },
    proof: {
      governor: governor.proof,
      council: [councilA.proof, councilB.proof],
    },
    allowed: { governor: ALLOWED_BINARY, council: ALLOWED_BINARY },
  };
}

describe("SubmitEncryptedVote", () => {
  it("verifies, appends atomically, publishes crypto.vote.submitted, and audits", async () => {
    const h = makeHarness();

    const result = await h.submit.execute(validRequest("vt-happy"));

    expect(result.isOk()).toBe(true);
    const data = result.unwrap();
    expect(data.voteToken).toBe("vt-happy");
    expect(data.idempotent).toBe(false);
    expect(data.sequence).toBe("1");

    // Appended to the log; the event + audit recorded exactly once.
    expect(h.voteLog.size()).toBe(1);
    expect(h.eventBus.names()).toEqual(["crypto.vote.submitted"]);
    expect(h.auditWriter.actions()).toEqual(["EncryptedVoteSubmitted"]);
  });

  it("is idempotent: replaying the same voteToken appends/publishes/audits only once (D3-7)", async () => {
    const h = makeHarness();
    const request = validRequest("vt-dupe");

    const first = (await h.submit.execute(request)).unwrap();
    const second = (await h.submit.execute(request)).unwrap();

    expect(first.idempotent).toBe(false);
    expect(second.idempotent).toBe(true);
    // Same sequence returned; no second append, publish, or audit.
    expect(second.sequence).toBe(first.sequence);
    expect(h.voteLog.size()).toBe(1);
    expect(h.eventBus.published).toHaveLength(1);
    expect(h.auditWriter.records).toHaveLength(1);
  });

  it("rejects an invalid governor proof and performs no side effects (fail-closed, P-VC4)", async () => {
    const h = makeHarness();
    const request = validRequest("vt-bad-gov");
    // Tamper the governor proof so verification fails. (Single-governor legacy
    // path — the request carries a scalar governor proof.)
    const governorProof = request.proof.governor as { challenges: string[]; responses: string[] };
    const tampered: SubmitEncryptedVoteRequest = {
      ...request,
      proof: {
        ...request.proof,
        governor: {
          challenges: [...governorProof.challenges],
          responses: governorProof.responses.map((r, i) =>
            i === 0 ? (BigInt(r) + 1n).toString(10) : r,
          ),
        },
      },
    };

    const result = await h.submit.execute(tampered);

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().constructor.name).toBe("InvalidBallotProofError");
    expect(h.voteLog.size()).toBe(0);
    expect(h.eventBus.published).toHaveLength(0);
    expect(h.auditWriter.records).toHaveLength(0);
  });

  it("rejects when a council component proof is invalid (per-component verify, P-VC4)", async () => {
    const h = makeHarness();
    const request = validRequest("vt-bad-council");
    const tampered: SubmitEncryptedVoteRequest = {
      ...request,
      proof: {
        ...request.proof,
        council: request.proof.council.map((p, idx) =>
          idx === 1
            ? {
                challenges: [...p.challenges],
                responses: p.responses.map((r, i) => (i === 0 ? (BigInt(r) + 1n).toString(10) : r)),
              }
            : p,
        ),
      },
    };

    const result = await h.submit.execute(tampered);

    expect(result.isErr()).toBe(true);
    expect(result.unwrapErr().constructor.name).toBe("InvalidBallotProofError");
    expect(h.voteLog.size()).toBe(0);
  });

  it("fails closed with ElectionKeyUnavailableError when no key is available", async () => {
    const h = makeHarness(false);

    const result = await h.submit.execute(validRequest("vt-no-key"));

    expect(result.isErr()).toBe(true);
    const error = result.unwrapErr();
    expect(error.constructor.name).toBe("ElectionKeyUnavailableError");
    expect(error.code).toBe("DEPENDENCY_UNAVAILABLE");
    expect(h.voteLog.size()).toBe(0);
    expect(h.eventBus.published).toHaveLength(0);
  });

  it("keeps the event + audit free of identity and ciphertext (unlinkability, P-VC1/P-VC3)", async () => {
    const h = makeHarness();
    const request = validRequest("vt-secrecy");

    await h.submit.execute(request);

    // The event payload carries ONLY { voteToken, occurredAt }.
    const event = h.eventBus.published[0]!;
    expect(event.eventName).toBe("crypto.vote.submitted");
    expect(Object.keys(event.payload as object).sort()).toEqual(["occurredAt", "voteToken"]);

    // No ciphertext leaks into the audit or the event.
    const auditBlob = JSON.stringify(h.auditWriter.records);
    const eventBlob = JSON.stringify(h.eventBus.published);
    const governorCt = request.ciphertext.governor as { c1: string };
    expect(auditBlob).not.toContain(governorCt.c1);
    expect(eventBlob).not.toContain(governorCt.c1);
  });
});
