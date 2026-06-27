/**
 * SubmitEncryptedVote — the core encrypted-vote ingestion use case
 * (US-011 / US-012). Invoked via the ballot-voting confirm hand-off
 * (`BallotConfirmationConsumerPort`, D3-9), never as a standalone public
 * endpoint.
 *
 * Flow (verify-before-append, fail-closed — P-VC4; idempotent — D3-7;
 * unlinkable — P-VC1):
 *   1. fetch the election public key ({@link ElectionKeyProviderPort}); `null`
 *      → {@link ElectionKeyUnavailableError} (fail closed — cannot verify);
 *   2. verify the GOVERNOR component and EACH COUNCIL component with the pure
 *      {@link BallotEncryptionVerifier} (any err → return it — never append an
 *      unproven ciphertext);
 *   3. build the value objects + the {@link EncryptedVote} aggregate (records
 *      `crypto.vote.submitted` — `{ voteToken, occurredAt }` only);
 *   4. `appendAtomic` the vote + its immutable-log entry in one transaction;
 *   5. if `inserted === false` (a row with the same `voteToken` already existed)
 *      → IDEMPOTENT replay: return the existing result WITHOUT re-publishing or
 *      re-auditing;
 *   6. if inserted → publish the pulled domain events and audit (NO identity, NO
 *      ciphertext), then return `{ voteToken, sequence, idempotent: false }`.
 *
 * Orchestration only: depends solely on ports + the domain. Pure TypeScript —
 * no framework / IO imports.
 */
import type { CiphertextHex, DisjunctiveProofJson } from "@election/crypto";
import type { AuditWriter, Clock, EventBus } from "@election/shared-types";
import { ActorType } from "@election/shared-types";

import { AppError, Result, ok, err } from "../../../../core/domain";
import { ValidationError } from "../../../../core/domain";
import {
  BallotEncryptionVerifier,
  BallotProof,
  EncryptedBallot,
  EncryptedVote,
  VoteToken,
} from "../../domain";
import { ElectionKeyUnavailableError } from "../errors";
import type { ElectionKeyProviderPort, EncryptedVoteLogRepository } from "../ports";
import { toEventEnvelope } from "../support/event-envelope";

/** Serialized ciphertexts for one ballot pair (governor + per-seat council). */
export interface SubmitEncryptedVoteCiphertext {
  /**
   * Ciphertext(s) for the GOVERNOR ballot. A single ciphertext (legacy
   * candidate-derived encoding) or a 0/1 INDICATOR VECTOR — one ciphertext per
   * governor candidate slot (MJ-3, task 5.3). Both are accepted (additive).
   */
  readonly governor: CiphertextHex | CiphertextHex[];
  /** Ciphertexts for the COUNCIL ballot (one per candidate slot). */
  readonly council: CiphertextHex[];
}

/** Serialized well-formedness proofs aligned to {@link SubmitEncryptedVoteCiphertext}. */
export interface SubmitEncryptedVoteProof {
  /** Proof(s) for the GOVERNOR ciphertext(s) — single, or aligned with the vector. */
  readonly governor: DisjunctiveProofJson | DisjunctiveProofJson[];
  /** Proofs for the COUNCIL ciphertexts (aligned by index). */
  readonly council: DisjunctiveProofJson[];
}

/** Allowed plaintext set each component's proof must cover. */
export interface SubmitEncryptedVoteAllowed {
  /** Allowed values for the GOVERNOR ciphertext (e.g. `[0, 1]`). */
  readonly governor: number[];
  /** Allowed values for each COUNCIL ciphertext (e.g. `[0, 1]`). */
  readonly council: number[];
}

/** Request to submit a verified, encrypted vote (identity-free by construction). */
export interface SubmitEncryptedVoteRequest {
  /** Opaque, anonymous locator + idempotency key (D3-7). */
  readonly voteToken: string;
  /** Election the vote belongs to. */
  readonly electionId: string;
  /** District the vote belongs to (per-district tally key). */
  readonly districtCode: string;
  /** Serialized ElGamal ciphertexts (no plaintext). */
  readonly ciphertext: SubmitEncryptedVoteCiphertext;
  /** Serialized Chaum-Pedersen well-formedness proofs. */
  readonly proof: SubmitEncryptedVoteProof;
  /** Allowed plaintext sets the proofs must cover. */
  readonly allowed: SubmitEncryptedVoteAllowed;
  /** When the vote was submitted (defaults to the clock). */
  readonly submittedAt?: Date;
}

/** Result of submitting an encrypted vote (or replaying an existing one). */
export interface SubmitEncryptedVoteResult {
  /** The opaque vote token (verification locator / receipt tracking id). */
  readonly voteToken: string;
  /** The immutable-log sequence as a string (BigInt-safe). */
  readonly sequence: string;
  /** `true` when this call replayed an already-stored vote (idempotent). */
  readonly idempotent: boolean;
}

/** Collaborators required by {@link SubmitEncryptedVote}. */
export interface SubmitEncryptedVoteDeps {
  readonly keyProvider: ElectionKeyProviderPort;
  readonly voteLog: EncryptedVoteLogRepository;
  readonly eventBus: EventBus;
  readonly auditWriter: AuditWriter;
  readonly clock: Clock;
}

/** Use case: verify + append an encrypted vote, idempotently (US-011/US-012). */
export class SubmitEncryptedVote {
  constructor(private readonly deps: SubmitEncryptedVoteDeps) {}

  async execute(
    request: SubmitEncryptedVoteRequest,
  ): Promise<Result<SubmitEncryptedVoteResult, AppError>> {
    // (1) Fetch the election public key — fail closed if unavailable (cannot verify).
    const key = await this.deps.keyProvider.getElectionPublicKey(request.electionId);
    if (key === null) {
      return err(
        new ElectionKeyUnavailableError(undefined, {
          details: { electionId: request.electionId },
        }),
      );
    }

    // (2) Verify GOVERNOR + each COUNCIL component (verify-before-append, P-VC4).
    const verified = this.verifyAllComponents(request, key.publicKeyHex);
    if (verified.isErr()) {
      return err(verified.unwrapErr());
    }

    // (3) Build the value objects + aggregate (records crypto.vote.submitted).
    const built = this.buildVote(request);
    if (built.isErr()) {
      return err(built.unwrapErr());
    }
    const vote = built.unwrap();

    // (4) Atomically append the vote + its immutable-log entry (insert-or-ignore).
    const appended = await this.deps.voteLog.appendAtomic(vote);

    // (5) Idempotent replay — the token already existed: no re-publish / re-audit.
    if (!appended.inserted) {
      return ok({
        voteToken: request.voteToken,
        sequence: appended.entry.sequence.toString(),
        idempotent: true,
      });
    }

    // (6a) Publish the recorded domain events (crypto.vote.submitted — no identity).
    for (const event of vote.pullDomainEvents()) {
      await this.deps.eventBus.publish(toEventEnvelope(event));
    }

    // (6b) Audit the submission — NO identity, NO ciphertext (P-VC1 / P-VC3).
    await this.deps.auditWriter.record({
      actorType: ActorType.SYSTEM,
      action: "EncryptedVoteSubmitted",
      entityRef: request.electionId,
      metadata: { voteToken: request.voteToken, districtCode: request.districtCode },
    });

    return ok({
      voteToken: request.voteToken,
      sequence: appended.entry.sequence.toString(),
      idempotent: false,
    });
  }

  /** Verifies every ballot component; fail-closed on the first failure (P-VC4). */
  private verifyAllComponents(
    request: SubmitEncryptedVoteRequest,
    publicKeyHex: string,
  ): Result<void, AppError> {
    // GOVERNOR: a single ciphertext (legacy) or a 0/1 indicator vector (MJ-3) —
    // normalize to aligned arrays and verify each component independently.
    const governorCts = Array.isArray(request.ciphertext.governor)
      ? request.ciphertext.governor
      : [request.ciphertext.governor];
    const governorProofs = Array.isArray(request.proof.governor)
      ? request.proof.governor
      : [request.proof.governor];
    if (governorCts.length !== governorProofs.length) {
      return err(
        new ValidationError("GOVERNOR ciphertext / proof vectors must be the same length", {
          details: { ciphertexts: governorCts.length, proofs: governorProofs.length },
        }),
      );
    }
    for (let i = 0; i < governorCts.length; i += 1) {
      const component = BallotEncryptionVerifier.verify({
        ciphertext: governorCts[i]!,
        proof: governorProofs[i]!,
        publicKeyHex,
        allowed: request.allowed.governor,
      });
      if (component.isErr()) {
        return err(component.unwrapErr());
      }
    }

    const council = request.ciphertext.council;
    const councilProofs = request.proof.council;
    for (let i = 0; i < council.length; i += 1) {
      const component = BallotEncryptionVerifier.verify({
        ciphertext: council[i]!,
        proof: councilProofs[i]!,
        publicKeyHex,
        allowed: request.allowed.council,
      });
      if (component.isErr()) {
        return err(component.unwrapErr());
      }
    }
    return ok(undefined);
  }

  /** Builds the value objects + the {@link EncryptedVote} aggregate. */
  private buildVote(request: SubmitEncryptedVoteRequest): Result<EncryptedVote, AppError> {
    const voteToken = VoteToken.create(request.voteToken);
    if (voteToken.isErr()) {
      return err(voteToken.unwrapErr());
    }
    const ciphertext = EncryptedBallot.create({
      governor: request.ciphertext.governor,
      council: request.ciphertext.council,
    });
    if (ciphertext.isErr()) {
      return err(ciphertext.unwrapErr());
    }
    const proof = BallotProof.create({
      governor: request.proof.governor,
      council: request.proof.council,
    });
    if (proof.isErr()) {
      return err(proof.unwrapErr());
    }
    return ok(
      EncryptedVote.create({
        voteToken: voteToken.unwrap(),
        electionId: request.electionId,
        districtCode: request.districtCode,
        ciphertext: ciphertext.unwrap(),
        proof: proof.unwrap(),
        submittedAt: request.submittedAt ?? this.deps.clock.now(),
      }),
    );
  }
}
