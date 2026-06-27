/**
 * GetElectionEncryptionKey — backs `GET /api/v1/votes/encryption-key` (US-011).
 *
 * Returns the election public key + group params the client (apps/web) uses to
 * encrypt the ballot end-to-end before submission. The use case programs against
 * the {@link ElectionKeyProviderPort}; caching (`vc:election-key:{electionId}`,
 * data-model.md) lives in the infrastructure adapter so the use case stays pure
 * and deterministic.
 *
 * A `null` from the provider (no active election, or the provider is not ready)
 * → {@link ElectionKeyUnavailableError} (503 KEY_UNAVAILABLE), the documented
 * fail-closed behaviour for this endpoint.
 *
 * Orchestration only. Pure TypeScript — no framework / IO imports.
 */
import type { AppError, Result } from "../../../../core/domain";
import { err, ok } from "../../../../core/domain";
import { ElectionKeyUnavailableError } from "../errors";
import type { ElectionKeyProviderPort } from "../ports";

/** Request for an election's public encryption key. */
export interface GetElectionEncryptionKeyRequest {
  /** Election whose public key is requested. */
  readonly electionId: string;
}

/** The published election public key + group params (no private material). */
export interface GetElectionEncryptionKeyResult {
  readonly electionId: string;
  /** Encryption scheme identifier (e.g. "exponential-elgamal"). */
  readonly scheme: string;
  /** Elliptic curve identifier (e.g. "secp256k1"). */
  readonly curve: string;
  /** Compressed-hex public key point. */
  readonly publicKeyHex: string;
}

/** Collaborators required by {@link GetElectionEncryptionKey}. */
export interface GetElectionEncryptionKeyDeps {
  readonly keyProvider: ElectionKeyProviderPort;
}

/** Use case: return an election's public encryption key (US-011). */
export class GetElectionEncryptionKey {
  constructor(private readonly deps: GetElectionEncryptionKeyDeps) {}

  async execute(
    request: GetElectionEncryptionKeyRequest,
  ): Promise<Result<GetElectionEncryptionKeyResult, AppError>> {
    const key = await this.deps.keyProvider.getElectionPublicKey(request.electionId);
    if (key === null) {
      return err(
        new ElectionKeyUnavailableError(undefined, {
          details: { electionId: request.electionId },
        }),
      );
    }
    return ok({
      electionId: key.electionId,
      scheme: key.scheme,
      curve: key.curve,
      publicKeyHex: key.publicKeyHex,
    });
  }
}
