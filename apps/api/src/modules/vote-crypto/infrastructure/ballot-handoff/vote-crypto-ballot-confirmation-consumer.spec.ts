/**
 * Unit tests (Wave 5, task 5.2) — {@link VoteCryptoBallotConfirmationConsumer}.
 *
 * Uses framework-free fakes (a recording `SubmitEncryptedVote`, a recording
 * logger) + the real dev {@link StubElectionKeyProvider} so encryption uses a
 * genuine, reproducible keypair (the test can decrypt to assert the encoding).
 * A small `allowedMax` keeps the disjunctive proofs fast.
 *
 * Asserts:
 *   - a confirmed ballot triggers exactly one SubmitEncryptedVote call carrying
 *     a deterministic, one-way voteToken + present ciphertext/proof;
 *   - same sealed ballot twice ⇒ same voteToken (idempotent redelivery);
 *   - governor encodes as a single ciphertext, council as one-per-candidate;
 *   - no-vote / abstain encodes 0 (governor) and a single 0 ciphertext (council);
 *   - the candidate ids / plaintext never appear in the voteToken or the logs;
 *   - submission errors propagate (so at-least-once delivery retries);
 *   - idempotent replay (`inserted:false`) is treated as success;
 *   - a missing election key throws (retryable).
 */
import { decrypt, deserializeCiphertext, type CiphertextHex } from "@election/crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { AppError, ErrorCode, ok, err, type Result } from "../../../../core/domain";
import { BallotKind } from "../../../ballot-voting/domain";
import type { SealedBallot } from "../../../ballot-voting/application/ports";
import type {
  ElectionKeyProviderPort,
  ElectionPublicKeyView,
  SubmitEncryptedVote,
  SubmitEncryptedVoteRequest,
  SubmitEncryptedVoteResult,
} from "../../application";
import { StubElectionKeyProvider } from "../key-provider";
import { VoteCryptoBallotConfirmationConsumer } from "./vote-crypto-ballot-confirmation-consumer";
import type {
  CandidateOrderingPort,
  DistrictCandidateOrdering,
} from "./candidate-ordering-port";

/** Narrows the (single | indicator-vector) governor ciphertext to a scalar. */
const asSingleCt = (g: CiphertextHex | CiphertextHex[]): CiphertextHex =>
  Array.isArray(g) ? g[0]! : g;

/** Recording fake of the SubmitEncryptedVote use case. */
class RecordingSubmit {
  readonly calls: SubmitEncryptedVoteRequest[] = [];
  private overridden = false;

  constructor(
    private result: Result<SubmitEncryptedVoteResult, AppError> = ok({
      voteToken: "tok",
      sequence: "1",
      idempotent: false,
    }),
  ) {}

  async execute(
    request: SubmitEncryptedVoteRequest,
  ): Promise<Result<SubmitEncryptedVoteResult, AppError>> {
    this.calls.push(request);
    // By default, echo the submitted voteToken (the real use case does), so the
    // consumer's MJ-4 return value reflects the deterministic durable locator.
    if (!this.overridden) {
      return ok({ voteToken: request.voteToken, sequence: "1", idempotent: false });
    }
    return this.result;
  }

  setResult(result: Result<SubmitEncryptedVoteResult, AppError>): void {
    this.result = result;
    this.overridden = true;
  }
}

/** Key provider that always returns `null` (no key published yet). */
class NullKeyProvider implements ElectionKeyProviderPort {
  async getElectionPublicKey(): Promise<ElectionPublicKeyView | null> {
    return null;
  }
}

const ELECTION_ID = "election-1";
const SESSION_ID = "session-abc";
const PEPPER = new TextEncoder().encode("dev-pepper-secret");
const ALLOWED_MAX = 31;

const GOV_CANDIDATE = "cand-gov-9";
const COUNCIL_CANDIDATES = ["cand-c-1", "cand-c-2", "cand-c-3"];

const sealedOf = (overrides: Partial<SealedBallot> = {}): SealedBallot => ({
  ballotSessionId: SESSION_ID,
  electionId: ELECTION_ID,
  districtCode: "BKK-01",
  choices: [
    { kind: BallotKind.GOVERNOR, candidateIds: [GOV_CANDIDATE], noVote: false },
    { kind: BallotKind.COUNCIL, candidateIds: COUNCIL_CANDIDATES, noVote: false },
  ],
  sealedAt: "2026-06-25T03:00:00.000Z",
  ...overrides,
});

type RecordingLogger = { info: ReturnType<typeof vi.fn> };

const makeConsumer = (
  submit: RecordingSubmit,
  keyProvider: ElectionKeyProviderPort = new StubElectionKeyProvider(),
  logger: RecordingLogger = { info: vi.fn() },
): { consumer: VoteCryptoBallotConfirmationConsumer; logger: RecordingLogger } => {
  const consumer = new VoteCryptoBallotConfirmationConsumer({
    submitEncryptedVote: submit as unknown as SubmitEncryptedVote,
    keyProvider,
    pepper: PEPPER,
    logger,
    allowedMax: ALLOWED_MAX,
  });
  return { consumer, logger };
};

describe("VoteCryptoBallotConfirmationConsumer", () => {
  let submit: RecordingSubmit;

  beforeEach(() => {
    submit = new RecordingSubmit();
  });

  it("submits exactly one encrypted vote with ciphertext + proof present", async () => {
    const { consumer } = makeConsumer(submit);

    await consumer.acceptConfirmedBallot(sealedOf());

    expect(submit.calls).toHaveLength(1);
    const req = submit.calls[0]!;
    expect(req.electionId).toBe(ELECTION_ID);
    expect(req.districtCode).toBe("BKK-01");
    expect(asSingleCt(req.ciphertext.governor)).toMatchObject({
      c1: expect.any(String),
      c2: expect.any(String),
    });
    expect((Array.isArray(req.proof.governor) ? req.proof.governor[0]! : req.proof.governor).challenges.length).toBe(ALLOWED_MAX + 1);
    expect(req.allowed.governor).toHaveLength(ALLOWED_MAX + 1);
    expect(req.submittedAt).toEqual(new Date("2026-06-25T03:00:00.000Z"));
  });

  it("derives a deterministic voteToken (same sealed twice ⇒ same token)", async () => {
    const { consumer } = makeConsumer(submit);

    await consumer.acceptConfirmedBallot(sealedOf());
    await consumer.acceptConfirmedBallot(sealedOf());

    expect(submit.calls).toHaveLength(2);
    expect(submit.calls[0]!.voteToken).toBe(submit.calls[1]!.voteToken);
    // Hex HMAC-SHA-256 → 64 hex chars.
    expect(submit.calls[0]!.voteToken).toMatch(/^[0-9a-f]{64}$/);
  });

  it("produces different tokens for different sessions", async () => {
    const { consumer } = makeConsumer(submit);

    await consumer.acceptConfirmedBallot(sealedOf());
    await consumer.acceptConfirmedBallot(sealedOf({ ballotSessionId: "session-other" }));

    expect(submit.calls[0]!.voteToken).not.toBe(submit.calls[1]!.voteToken);
  });

  it("encodes governor as a single ciphertext and council one-per-candidate", async () => {
    const { consumer } = makeConsumer(submit);

    await consumer.acceptConfirmedBallot(sealedOf());

    const req = submit.calls[0]!;
    expect(req.ciphertext.council).toHaveLength(COUNCIL_CANDIDATES.length);
    expect(req.proof.council).toHaveLength(COUNCIL_CANDIDATES.length);
  });

  it("encodes selections to recoverable, deterministic, in-range plaintexts", async () => {
    const { consumer } = makeConsumer(submit);
    await consumer.acceptConfirmedBallot(sealedOf());

    const req = submit.calls[0]!;
    const { sk } = StubElectionKeyProvider.deriveKeyPair(ELECTION_ID);

    const gov = decrypt(sk, deserializeCiphertext(asSingleCt(req.ciphertext.governor)));
    expect(gov).toBeGreaterThanOrEqual(1);
    expect(gov).toBeLessThanOrEqual(ALLOWED_MAX);

    const council = req.ciphertext.council.map((c) => decrypt(sk, deserializeCiphertext(c)));
    for (const value of council) {
      expect(value).toBeGreaterThanOrEqual(1);
      expect(value).toBeLessThanOrEqual(ALLOWED_MAX);
    }

    // Deterministic: re-running yields the same governor plaintext.
    submit.calls.length = 0;
    await consumer.acceptConfirmedBallot(sealedOf());
    const gov2 = decrypt(sk, deserializeCiphertext(asSingleCt(submit.calls[0]!.ciphertext.governor)));
    expect(gov2).toBe(gov);
  });

  it("encodes no-vote / abstain as 0 (governor) and a single 0 ciphertext (council)", async () => {
    const { consumer } = makeConsumer(submit);
    await consumer.acceptConfirmedBallot(
      sealedOf({
        choices: [
          { kind: BallotKind.GOVERNOR, candidateIds: [], noVote: true },
          { kind: BallotKind.COUNCIL, candidateIds: [], noVote: true },
        ],
      }),
    );

    const req = submit.calls[0]!;
    const { sk } = StubElectionKeyProvider.deriveKeyPair(ELECTION_ID);

    expect(decrypt(sk, deserializeCiphertext(asSingleCt(req.ciphertext.governor)))).toBe(0);
    expect(req.ciphertext.council).toHaveLength(1);
    expect(decrypt(sk, deserializeCiphertext(req.ciphertext.council[0]!))).toBe(0);
  });

  it("never leaks candidate ids / plaintext into the voteToken", async () => {
    const { consumer } = makeConsumer(submit);
    await consumer.acceptConfirmedBallot(sealedOf());

    const token = submit.calls[0]!.voteToken;
    for (const id of [GOV_CANDIDATE, ...COUNCIL_CANDIDATES]) {
      expect(token).not.toContain(id);
    }
  });

  it("logs only non-secret routing metadata (no choices / candidate ids)", async () => {
    const { consumer, logger } = makeConsumer(submit);
    await consumer.acceptConfirmedBallot(sealedOf());

    expect(logger.info).toHaveBeenCalledTimes(1);
    const [, context] = logger.info.mock.calls[0]!;
    expect(context).toEqual({
      ballotSessionId: SESSION_ID,
      electionId: ELECTION_ID,
      districtCode: "BKK-01",
      idempotent: false,
    });

    const serialized = JSON.stringify(context);
    for (const id of [GOV_CANDIDATE, ...COUNCIL_CANDIDATES]) {
      expect(serialized).not.toContain(id);
    }
  });

  it("treats an idempotent replay (inserted:false) as success and still returns the locator", async () => {
    submit.setResult(ok({ voteToken: "tok", sequence: "7", idempotent: true }));
    const { consumer, logger } = makeConsumer(submit);

    await expect(consumer.acceptConfirmedBallot(sealedOf())).resolves.toEqual({ trackingId: "tok" });
    const [, context] = logger.info.mock.calls[0]!;
    expect(context).toMatchObject({ idempotent: true });
  });

  it("propagates a submission error (so at-least-once delivery retries)", async () => {
    submit.setResult(err(new AppError(ErrorCode.VALIDATION, "bad proof")));
    const { consumer } = makeConsumer(submit);

    await expect(consumer.acceptConfirmedBallot(sealedOf())).rejects.toThrow(/bad proof/);
  });

  it("throws when the election public key is unavailable (retryable)", async () => {
    const { consumer } = makeConsumer(submit, new NullKeyProvider());

    await expect(consumer.acceptConfirmedBallot(sealedOf())).rejects.toThrow(
      /election public key unavailable/,
    );
    expect(submit.calls).toHaveLength(0);
  });

  // -- MJ-4: durable receipt locator (trackingId = voteToken) -----------------
  it("returns the durable voteToken as the receipt trackingId (MJ-4 / US-015)", async () => {
    const { consumer } = makeConsumer(submit);

    const result = await consumer.acceptConfirmedBallot(sealedOf());

    expect(result).toEqual({ trackingId: submit.calls[0]!.voteToken });
    expect((result as { trackingId: string }).trackingId).toMatch(/^[0-9a-f]{64}$/);
  });
});

// -- MJ-3: per-candidate 0/1 indicator-vector encoding (flagged) --------------

/** Fake candidate ordering source for indicator-vector encoding tests. */
class FakeCandidateOrdering implements CandidateOrderingPort {
  constructor(private readonly ordering: DistrictCandidateOrdering) {}

  async getOrdering(_districtCode: string): Promise<DistrictCandidateOrdering> {
    return this.ordering;
  }
}

describe("VoteCryptoBallotConfirmationConsumer (indicator-vector mode, MJ-3)", () => {
  const GOV_ORDER = ["g1", "g2", "g3"];
  const COUNCIL_ORDER = ["c1", "c2", "c3", "c4"];
  const ordering: DistrictCandidateOrdering = {
    governorCandidateIds: GOV_ORDER,
    councilCandidateIds: COUNCIL_ORDER,
  };

  const makeIndicatorConsumer = (
    submit: RecordingSubmit,
  ): VoteCryptoBallotConfirmationConsumer =>
    new VoteCryptoBallotConfirmationConsumer({
      submitEncryptedVote: submit as unknown as SubmitEncryptedVote,
      keyProvider: new StubElectionKeyProvider(),
      pepper: PEPPER,
      indicatorVector: true,
      candidateOrdering: new FakeCandidateOrdering(ordering),
    });

  const decryptVector = (cts: CiphertextHex[]): number[] => {
    const { sk } = StubElectionKeyProvider.deriveKeyPair(ELECTION_ID);
    return cts.map((c) => decrypt(sk, deserializeCiphertext(c)));
  };

  it("requires a candidate-ordering dependency when enabled", () => {
    expect(
      () =>
        new VoteCryptoBallotConfirmationConsumer({
          submitEncryptedVote: new RecordingSubmit() as unknown as SubmitEncryptedVote,
          keyProvider: new StubElectionKeyProvider(),
          pepper: PEPPER,
          indicatorVector: true,
        }),
    ).toThrow(/candidateOrdering is required/);
  });

  it("encodes governor + council as aligned 0/1 indicator vectors with allowed [0,1]", async () => {
    const submit = new RecordingSubmit();
    const consumer = makeIndicatorConsumer(submit);

    await consumer.acceptConfirmedBallot(
      sealedOf({
        choices: [
          { kind: BallotKind.GOVERNOR, candidateIds: ["g2"], noVote: false },
          { kind: BallotKind.COUNCIL, candidateIds: ["c1", "c3"], noVote: false },
        ],
      }),
    );

    const req = submit.calls[0]!;
    const governor = req.ciphertext.governor as CiphertextHex[];
    const council = req.ciphertext.council;

    expect(governor).toHaveLength(GOV_ORDER.length);
    expect(council).toHaveLength(COUNCIL_ORDER.length);
    // One ciphertext per candidate, 1 for the selected candidate(s), else 0.
    expect(decryptVector(governor)).toEqual([0, 1, 0]);
    expect(decryptVector(council)).toEqual([1, 0, 1, 0]);

    // Allowed set is [0,1]; proofs are aligned per candidate.
    expect(req.allowed.governor).toEqual([0, 1]);
    expect(req.allowed.council).toEqual([0, 1]);
    expect(req.proof.governor as unknown[]).toHaveLength(GOV_ORDER.length);
    expect(req.proof.council).toHaveLength(COUNCIL_ORDER.length);
  });

  it("encodes a no-vote / abstain ballot as all-zero indicator vectors", async () => {
    const submit = new RecordingSubmit();
    const consumer = makeIndicatorConsumer(submit);

    await consumer.acceptConfirmedBallot(
      sealedOf({
        choices: [
          { kind: BallotKind.GOVERNOR, candidateIds: [], noVote: true },
          { kind: BallotKind.COUNCIL, candidateIds: [], noVote: true },
        ],
      }),
    );

    const req = submit.calls[0]!;
    expect(decryptVector(req.ciphertext.governor as CiphertextHex[])).toEqual([0, 0, 0]);
    expect(decryptVector(req.ciphertext.council)).toEqual([0, 0, 0, 0]);
  });

  it("still returns the durable voteToken as the trackingId (MJ-4)", async () => {
    const submit = new RecordingSubmit();
    const consumer = makeIndicatorConsumer(submit);

    const result = await consumer.acceptConfirmedBallot(sealedOf());

    expect(result).toEqual({ trackingId: submit.calls[0]!.voteToken });
  });
});
