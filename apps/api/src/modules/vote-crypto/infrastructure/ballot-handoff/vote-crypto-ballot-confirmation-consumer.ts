/**
 * VoteCryptoBallotConfirmationConsumer — vote-crypto's implementation of
 * ballot-voting's `BallotConfirmationConsumerPort` (D3-9). It replaces the
 * `NoopBallotConfirmationConsumer` stub: on `acceptConfirmedBallot(sealed)` it
 * encrypts the confirmed selections and submits them through
 * {@link SubmitEncryptedVote} (verify-before-append, idempotent, unlinkable).
 *
 * Unlinkability (US-012): the durable locator is an anonymous, deterministic
 * `voteToken = HMAC-SHA-256(pepper, ballotSessionId)` (hex). Deterministic ⇒
 * at-least-once redelivery is idempotent (SubmitEncryptedVote is idempotent on
 * `voteToken`, D3-7). One-way (keyed MAC) ⇒ the stored token cannot be reversed
 * to the session without the secret `pepper`, and vote-crypto NEVER persists the
 * `ballotSessionId` — so no `voterId ↔ vote` mapping exists on this side.
 *
 * Interim server-side encryption (design Risk #2): true client-side E2E (the
 * browser encrypts under the election key, the server never sees plaintext) is
 * the follow-up. Until then this adapter performs the ElGamal encryption
 * server-side, behind the same port, so the full crypto + immutable-log flow is
 * runnable end-to-end and the swap to client ciphertext touches only this
 * adapter.
 *
 * SECRECY (P-VC3): logs ONLY non-secret routing metadata (`ballotSessionId`,
 * `electionId`, `districtCode`) — never the `choices` / candidate ids /
 * plaintext. Mirrors NoopBallotConfirmationConsumer's logging discipline.
 *
 * Outbound adapter — framework / IO is allowed here; it depends only on the
 * abstract ports + the pure `@election/crypto` primitives.
 */
import { Buffer } from "node:buffer";

import {
  type CiphertextHex,
  type DisjunctiveProofJson,
  type ECPoint,
  bytesToScalar,
  deserializePublicKey,
  encrypt,
  hmacSha256,
  proofToJson,
  prove,
  randomScalar,
  serializeCiphertext,
  sha256,
} from "@election/crypto";

import { BallotKind } from "../../../ballot-voting/domain";
import type {
  BallotChoice,
  BallotConfirmationConsumerPort,
  BallotConfirmationResult,
  SealedBallot,
} from "../../../ballot-voting/application/ports";
import type { ElectionKeyProviderPort, SubmitEncryptedVote } from "../../application";
import type { CandidateOrderingPort } from "./candidate-ordering-port";

/**
 * Default inclusive upper bound for the encoded selection integer. The proof's
 * allowed set is `[0..ALLOWED_MAX]` (0 = no-vote/abstain). 255 keeps the
 * disjunctive proof bounded while leaving ample room for a stable candidate
 * encoding (interim scheme — replaced by client-side E2E, Risk #2).
 */
export const DEFAULT_ALLOWED_MAX = 255;

/** The allowed plaintext set for a 0/1 indicator-vector component (MJ-3). */
export const INDICATOR_ALLOWED: readonly number[] = [0, 1];

/**
 * Minimal structured-logging surface (the foundation Pino logger satisfies it).
 * Kept local so this adapter never imports a concrete logger and stays trivially
 * unit-testable — mirrors NoopBallotConfirmationConsumer's `BallotHandoffLogger`.
 */
export interface VoteCryptoHandoffLogger {
  info(message: string, context?: Record<string, unknown>): void;
}

/** Construction dependencies for {@link VoteCryptoBallotConfirmationConsumer}. */
export interface VoteCryptoBallotConfirmationConsumerDeps {
  /** The verify-and-append use case (vote-crypto application). */
  readonly submitEncryptedVote: SubmitEncryptedVote;
  /** Supplies the election public key used to encrypt the selections. */
  readonly keyProvider: ElectionKeyProviderPort;
  /**
   * Secret HMAC pepper (a `Uint8Array`) injected from a `SecretsProvider`/config
   * at the composition root. Makes the anonymous `voteToken` one-way: it cannot
   * be reversed to the `ballotSessionId` without this key.
   */
  readonly pepper: Uint8Array;
  /** Optional structured logger; when omitted the consumer is silent. */
  readonly logger?: VoteCryptoHandoffLogger;
  /** Inclusive max encoded value / allowed-set bound (default 255). */
  readonly allowedMax?: number;
  /**
   * MJ-3 (task 5.3) — when `true`, encode each ballot as a per-candidate 0/1
   * INDICATOR VECTOR (allowed set `[0,1]`) aligned to candidate-number order via
   * {@link candidateOrdering}, instead of the legacy candidate-derived-integer
   * encoding. Default `false` preserves the existing behavior exactly.
   */
  readonly indicatorVector?: boolean;
  /**
   * Supplies the canonical candidate ordering for indicator-vector encoding.
   * REQUIRED when {@link indicatorVector} is `true`; ignored otherwise.
   */
  readonly candidateOrdering?: CandidateOrderingPort;
}

/** One built ballot component: a serialized ciphertext + its disjunctive proof. */
interface BuiltComponent {
  readonly ciphertext: CiphertextHex;
  readonly proof: DisjunctiveProofJson;
}

export class VoteCryptoBallotConfirmationConsumer
  implements BallotConfirmationConsumerPort
{
  private readonly submitEncryptedVote: SubmitEncryptedVote;
  private readonly keyProvider: ElectionKeyProviderPort;
  private readonly pepper: Uint8Array;
  private readonly logger?: VoteCryptoHandoffLogger;
  private readonly allowedMax: number;
  /** The proof's allowed plaintext set: `[0, 1, ..., allowedMax]`. */
  private readonly allowed: number[];
  /** Whether to encode per-candidate 0/1 indicator vectors (MJ-3). */
  private readonly indicatorVector: boolean;
  /** Candidate ordering source (required in indicator-vector mode). */
  private readonly candidateOrdering?: CandidateOrderingPort;

  constructor(deps: VoteCryptoBallotConfirmationConsumerDeps) {
    this.submitEncryptedVote = deps.submitEncryptedVote;
    this.keyProvider = deps.keyProvider;
    this.pepper = deps.pepper;
    this.logger = deps.logger;
    this.allowedMax = deps.allowedMax ?? DEFAULT_ALLOWED_MAX;
    this.allowed = Array.from({ length: this.allowedMax + 1 }, (_, i) => i);
    this.indicatorVector = deps.indicatorVector ?? false;
    this.candidateOrdering = deps.candidateOrdering;
    if (this.indicatorVector && this.candidateOrdering === undefined) {
      throw new Error(
        "VoteCryptoBallotConfirmationConsumer: candidateOrdering is required when indicatorVector is enabled",
      );
    }
  }

  /**
   * {@inheritDoc BallotConfirmationConsumerPort.acceptConfirmedBallot}
   *
   * Encrypts the sealed selections + submits them. Throws on a failed submit so
   * ballot-voting's at-least-once delivery can retry; an idempotent replay
   * (`inserted: false`) is treated as success.
   *
   * MJ-4 (task 5.4): RETURNS `{ trackingId: voteToken }` — the durable receipt
   * locator ballot-voting prints on the receipt so a voter can verify inclusion
   * against the bulletin board (US-015). The token is the same deterministic,
   * one-way `voteToken` submitted to the log.
   */
  async acceptConfirmedBallot(sealed: SealedBallot): Promise<BallotConfirmationResult> {
    // (1) Anonymous, deterministic, one-way locator + idempotency key (US-012).
    const voteToken = this.deriveVoteToken(sealed.ballotSessionId);

    // (2) Fetch + parse the election public key (cannot encrypt without it).
    const keyView = await this.keyProvider.getElectionPublicKey(sealed.electionId);
    if (keyView === null) {
      // Retryable: the key is not published yet — let at-least-once redeliver.
      throw new Error(
        `election public key unavailable for election ${sealed.electionId}`,
      );
    }
    const pk = deserializePublicKey(keyView.publicKeyHex);

    // (3) Encrypt the selections — legacy candidate-integer encoding, or the
    //     MJ-3 per-candidate 0/1 indicator-vector encoding (Risk #2: interim
    //     server-side encryption either way).
    const { governor, council, allowed } = this.indicatorVector
      ? await this.buildIndicatorComponents(pk, sealed)
      : this.buildLegacyComponents(pk, sealed.choices);

    // (4) Verify-and-append via the use case (idempotent on voteToken).
    const result = await this.submitEncryptedVote.execute({
      voteToken,
      electionId: sealed.electionId,
      districtCode: sealed.districtCode,
      ciphertext: {
        governor: governor.map((c) => c.ciphertext),
        council: council.map((c) => c.ciphertext),
      },
      proof: {
        governor: governor.map((c) => c.proof),
        council: council.map((c) => c.proof),
      },
      allowed,
      submittedAt: new Date(sealed.sealedAt),
    });

    if (result.isErr()) {
      const error = result.unwrapErr();
      // Throw so ballot-voting's at-least-once delivery retries the hand-off.
      throw new Error(`encrypted-vote submission failed: ${error.message}`);
    }

    // (5) Log ONLY non-secret routing metadata — never choices / candidate ids.
    this.logger?.info("ballot-confirmation: accepted by vote-crypto consumer", {
      ballotSessionId: sealed.ballotSessionId,
      electionId: sealed.electionId,
      districtCode: sealed.districtCode,
      idempotent: result.unwrap().idempotent,
      // NOTE: `choices` / candidate ids / plaintext deliberately omitted.
    });

    // (6) MJ-4: hand the durable locator back so ballot-voting can use it as the
    //     receipt's tracking id (US-015). It equals the submitted voteToken.
    return { trackingId: result.unwrap().voteToken };
  }

  /**
   * Legacy encoding (flag OFF): governor as a SINGLE candidate-derived
   * ciphertext, council as ONE ciphertext per selected candidate. Allowed set is
   * `[0..allowedMax]`. Preserves the original behavior exactly.
   */
  private buildLegacyComponents(
    pk: ECPoint,
    choices: readonly BallotChoice[],
  ): { governor: BuiltComponent[]; council: BuiltComponent[]; allowed: { governor: number[]; council: number[] } } {
    const governor = [this.buildComponent(pk, this.encodeGovernor(choices), this.allowed)];
    const councilValues = this.encodeCouncil(choices);
    const council = councilValues.map((m) => this.buildComponent(pk, m, this.allowed));
    return { governor, council, allowed: { governor: this.allowed, council: this.allowed } };
  }

  /**
   * MJ-3 indicator-vector encoding (flag ON): governor + council each become a
   * 0/1 vector — one ciphertext per candidate in candidate-number order (1 for a
   * selected candidate, 0 otherwise; all 0 for no-vote/abstain). Allowed set is
   * `[0,1]`, matching counting-results' homomorphic per-candidate tally (P-CR2).
   */
  private async buildIndicatorComponents(
    pk: ECPoint,
    sealed: SealedBallot,
  ): Promise<{ governor: BuiltComponent[]; council: BuiltComponent[]; allowed: { governor: number[]; council: number[] } }> {
    const ordering = await this.candidateOrdering!.getOrdering(sealed.districtCode);
    const allowed = [...INDICATOR_ALLOWED];
    const governorSelected = this.selectedCandidates(sealed.choices, BallotKind.GOVERNOR);
    const councilSelected = this.selectedCandidates(sealed.choices, BallotKind.COUNCIL);
    const governor = ordering.governorCandidateIds.map((id) =>
      this.buildComponent(pk, governorSelected.has(id) ? 1 : 0, allowed),
    );
    const council = ordering.councilCandidateIds.map((id) =>
      this.buildComponent(pk, councilSelected.has(id) ? 1 : 0, allowed),
    );
    return { governor, council, allowed: { governor: allowed, council: allowed } };
  }

  /** The set of candidate ids selected for `kind` (empty on no-vote/abstain). */
  private selectedCandidates(
    choices: readonly BallotChoice[],
    kind: BallotKind,
  ): ReadonlySet<string> {
    const choice = choices.find((c) => c.kind === kind);
    if (choice === undefined || choice.noVote || choice.candidateIds.length === 0) {
      return new Set<string>();
    }
    return new Set(choice.candidateIds);
  }

  /**
   * Derives the anonymous vote token: `HMAC-SHA-256(pepper, utf8(sessionId))`
   * rendered as lowercase hex. Deterministic (idempotent redelivery) + one-way
   * (not reversible without the pepper).
   */
  private deriveVoteToken(ballotSessionId: string): string {
    const mac = hmacSha256(this.pepper, new TextEncoder().encode(ballotSessionId));
    return Buffer.from(mac).toString("hex");
  }

  /** Builds a ciphertext + disjunctive proof encoding plaintext `m`. */
  private buildComponent(pk: ECPoint, m: number, allowed: number[]): BuiltComponent {
    const r = randomScalar();
    const ct = encrypt(pk, m, r);
    const proof = prove(pk, ct, m, r, allowed);
    return { ciphertext: serializeCiphertext(ct), proof: proofToJson(proof) };
  }

  /**
   * Governor encoding: a SINGLE plaintext — `0` for no-vote/abstain, otherwise a
   * stable small positive integer in `[1, allowedMax]` derived from the chosen
   * candidate id. The governor ballot allows at most one pick (the first id is
   * used defensively).
   */
  private encodeGovernor(choices: readonly BallotChoice[]): number {
    const choice = choices.find((c) => c.kind === BallotKind.GOVERNOR);
    if (choice === undefined || choice.noVote || choice.candidateIds.length === 0) {
      return 0;
    }
    return this.encodeCandidate(choice.candidateIds[0]!);
  }

  /**
   * Council encoding: ONE plaintext per chosen candidate id (each a stable
   * positive integer in `[1, allowedMax]`). No-vote / abstain / no selection ⇒ a
   * single `0` (one `encrypt(0)` ciphertext), so a council component is always
   * present.
   */
  private encodeCouncil(choices: readonly BallotChoice[]): number[] {
    const choice = choices.find((c) => c.kind === BallotKind.COUNCIL);
    if (choice === undefined || choice.noVote || choice.candidateIds.length === 0) {
      return [0];
    }
    return choice.candidateIds.map((id) => this.encodeCandidate(id));
  }

  /**
   * Maps a candidate id to a stable integer in `[1, allowedMax]`:
   * `(bytesToScalar(sha256(utf8(id))) mod allowedMax) + 1`. Deterministic and
   * bounded — an interim, reversible-by-lookup encoding for the server-side
   * stand-in (Risk #2); client-side E2E replaces it.
   */
  private encodeCandidate(candidateId: string): number {
    const digest = sha256(new TextEncoder().encode(candidateId));
    const reduced = bytesToScalar(digest) % BigInt(this.allowedMax);
    return Number(reduced) + 1;
  }
}
