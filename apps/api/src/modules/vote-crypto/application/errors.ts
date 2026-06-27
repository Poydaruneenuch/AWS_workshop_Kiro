/**
 * vote-crypto application errors.
 *
 * Orchestration-level failures the use cases raise that the domain layer does
 * not own. They extend the foundation {@link AppError} hierarchy; the interface
 * layer (Wave 5/6) maps them to HTTP additively (api-spec.md):
 *   - {@link ElectionKeyUnavailableError} → 503 (KEY_UNAVAILABLE)
 *
 * Proof / ciphertext failures REUSE the domain errors (`InvalidBallotProofError`,
 * `MalformedCiphertextError`) and the unlinkability denial reuses
 * `IdentityLinkageDeniedError` — this module does not redefine them.
 *
 * User-facing messages are in Thai (codes/identifiers stay English).
 * Pure TypeScript — no framework / IO imports.
 */
import { AppError, AppErrorOptions, ErrorCode } from "../../../core/domain";

/**
 * The election public key is not available — the {@link ElectionKeyProviderPort}
 * returned `null` (no active election, or the provider is not ready yet, D3-8).
 * Maps to HTTP 503 (KEY_UNAVAILABLE): the client cannot encrypt a ballot and the
 * server cannot verify one, so the request fails closed.
 */
export class ElectionKeyUnavailableError extends AppError {
  constructor(
    message = "ยังไม่มีกุญแจสาธารณะของการเลือกตั้ง (election key ยังไม่พร้อม)",
    options: AppErrorOptions = {},
  ) {
    super(ErrorCode.DEPENDENCY_UNAVAILABLE, message, options);
  }
}
