/**
 * SubmitDecryptionKeyShare — a trustee submits its verifiable partial
 * decryptions for an election (US-013.2). Each partial carries a DLEQ proof that
 * it was formed with the share backing the trustee's published share public key;
 * the use case verifies EVERY proof before storing (fail-closed soundness,
 * P-CR4) and is idempotent per trustee (insert-or-ignore on
 * `unique(electionId, trusteeId)`, data-model.md).
 *
 * Flow:
 *   1. load the threshold key ({@link ElectionKeyLifecyclePort}); `null` → fail
 *      closed ({@link ThresholdKeyUnavailableError}) — no share publics to verify
 *      against;
 *   2. build the trustee id + reconstruct each partial (hex point + JSON DLEQ);
 *   3. verify each partial's DLEQ against its share public point (any failure →
 *      {@link InvalidDleqProofError} — nothing is stored);
 *   4. `save` the {@link KeyShareSubmission} (insert-or-ignore — idempotent per
 *      trustee, returns `{ inserted }`);
 *   5. on a NEW submission, advance the {@link TallySession} into
 *      COLLECTING_SHARES and save it, then audit (no identity); a replay does
 *      neither;
 *   6. return `{ received, collected, threshold, idempotent }`.
 *
 * Orchestration only: depends solely on ports + the domain. Pure TypeScript —
 * no framework / IO imports.
 */
import {
  Dleq,
  pointFromHex,
  verifyPartial,
  type DleqProof,
  type DleqProofJson,
  type ECPoint,
  type PartialDecryption,
} from "@election/crypto";
import type { AuditWriter, Clock } from "@election/shared-types";
import { ActorType } from "@election/shared-types";

import { AppError, NotFoundError, Result, ok, err } from "../../../../core/domain";
import { InvalidDleqProofError, KeyShareSubmission, TrusteeId } from "../../domain";
import { ThresholdKeyUnavailableError } from "../errors";
import type { ElectionKeyLifecyclePort, KeyShareRepository, TallyResultRepository } from "../ports";

/** One serialized partial decryption a trustee submits (per aggregated column). */
export interface SubmitKeySharePartial {
  /** The contributing share's Shamir index (its `x` coordinate). */
  readonly index: number;
  /** The aggregated column's `c1` the partial was computed against (compressed-hex). */
  readonly c1: string;
  /** The partial decryption point `partial = s_index·c1` (compressed-hex). */
  readonly partial: string;
  /** The DLEQ proof attesting the partial was formed with the share's secret. */
  readonly dleq: DleqProofJson;
}

/** Request: a trustee's verifiable partial decryptions for an election. */
export interface SubmitDecryptionKeyShareRequest {
  /** Election the submission belongs to. */
  readonly electionId: string;
  /** Trustee that produced the partial decryptions. */
  readonly trusteeId: string;
  /** Verifiable partial decryptions, in the canonical aggregated-column order. */
  readonly partials: readonly SubmitKeySharePartial[];
  /** When the submission was received (defaults to the clock). */
  readonly submittedAt?: Date;
}

/** Result of submitting (or idempotently replaying) a key share. */
export interface SubmitDecryptionKeyShareResult {
  /** Always `true` — the submission was accepted (or already present). */
  readonly received: true;
  /** Distinct trustee submissions collected so far for the election. */
  readonly collected: number;
  /** The `k`-of-`n` threshold `k` for this election. */
  readonly threshold: number;
  /** `true` when this call replayed an already-stored submission (idempotent). */
  readonly idempotent: boolean;
}

/** Collaborators required by {@link SubmitDecryptionKeyShare}. */
export interface SubmitDecryptionKeyShareDeps {
  readonly results: TallyResultRepository;
  readonly keyShares: KeyShareRepository;
  readonly keyLifecycle: ElectionKeyLifecyclePort;
  readonly auditWriter: AuditWriter;
  readonly clock: Clock;
}

/** Use case: verify + store a trustee's partial decryptions (US-013.2). */
export class SubmitDecryptionKeyShare {
  constructor(private readonly deps: SubmitDecryptionKeyShareDeps) {}

  async execute(
    request: SubmitDecryptionKeyShareRequest,
  ): Promise<Result<SubmitDecryptionKeyShareResult, AppError>> {
    // (1) Load threshold key — fail closed if no share publics to verify against.
    const key = await this.deps.keyLifecycle.getThresholdKey(request.electionId);
    if (key === null) {
      return err(
        new ThresholdKeyUnavailableError(undefined, {
          details: { electionId: request.electionId },
        }),
      );
    }

    // (2) Build the trustee id.
    const trusteeId = TrusteeId.create(request.trusteeId);
    if (trusteeId.isErr()) {
      return err(trusteeId.unwrapErr());
    }

    // (3) Verify every partial's DLEQ proof (fail-closed — nothing stored on failure).
    const verified = this.verifyPartials(request.partials, key.sharePublics);
    if (verified.isErr()) {
      return err(verified.unwrapErr());
    }

    // (4) Build + idempotently store the submission (insert-or-ignore).
    const submission = KeyShareSubmission.create({
      electionId: request.electionId,
      trusteeId: trusteeId.unwrap(),
      partials: verified.unwrap(),
      submittedAt: request.submittedAt ?? this.deps.clock.now(),
    });
    const saved = await this.deps.keyShares.save(submission);

    // (5) On a NEW submission, advance the session + audit; a replay does neither.
    if (saved.inserted) {
      const session = await this.deps.results.loadSession(request.electionId);
      if (session === null) {
        return err(
          new NotFoundError("ยังไม่มีรอบการนับ (tally session) สำหรับการเลือกตั้งนี้", {
            details: { electionId: request.electionId },
          }),
        );
      }
      const collecting = session.collectShare();
      if (collecting.isErr()) {
        return err(collecting.unwrapErr());
      }
      await this.deps.results.saveSession(session);
      await this.deps.auditWriter.record({
        actorType: ActorType.SYSTEM,
        action: "DecryptionKeyShareSubmitted",
        entityRef: request.electionId,
        metadata: { electionId: request.electionId, trusteeId: request.trusteeId },
      });
    }

    // (6) Report progress against the threshold.
    const collected = await this.deps.keyShares.countByElection(request.electionId);
    return ok({
      received: true,
      collected,
      threshold: key.threshold,
      idempotent: !saved.inserted,
    });
  }

  /**
   * Verifies each partial's DLEQ proof against its share public point and the
   * supplied `c1`; returns the reconstructed {@link PartialDecryption}s. Fails
   * closed with {@link InvalidDleqProofError} on a missing share public, a
   * malformed point/proof, or a verification mismatch (P-CR4).
   */
  private verifyPartials(
    partials: readonly SubmitKeySharePartial[],
    sharePublics: ReadonlyMap<number, ECPoint>,
  ): Result<PartialDecryption[], AppError> {
    const out: PartialDecryption[] = [];
    for (const entry of partials) {
      const sharePub = sharePublics.get(entry.index);
      if (sharePub === undefined) {
        return err(
          new InvalidDleqProofError("ไม่มี share public key สำหรับ trustee index นี้", {
            details: { index: entry.index },
          }),
        );
      }

      let c1: ECPoint;
      let partial: ECPoint;
      let proof: DleqProof;
      try {
        c1 = pointFromHex(entry.c1);
        partial = pointFromHex(entry.partial);
        proof = Dleq.proofFromJson(entry.dleq);
      } catch (cause) {
        return err(
          new InvalidDleqProofError("partial decryption หรือ DLEQ proof ไม่ถูกต้อง (decode ไม่ได้)", {
            details: { index: entry.index },
            cause,
          }),
        );
      }

      if (!verifyPartial(sharePub, c1, partial, proof)) {
        return err(
          new InvalidDleqProofError("DLEQ proof ของ partial decryption ไม่ผ่านการตรวจสอบ", {
            details: { index: entry.index },
          }),
        );
      }
      out.push({ index: entry.index, partial, proof });
    }
    return ok(out);
  }
}
