/**
 * vote-crypto domain errors.
 *
 * Extend the foundation {@link AppError} hierarchy with the semantic failures of
 * encrypted-ballot verification and the unlinkability policy. These are
 * DISTINCT from the pure `@election/crypto` package errors (`CryptoError` and
 * subtypes): the crypto package stays independent of the domain hierarchy, and
 * the domain services translate its errors into these domain `AppError`s.
 *
 * The interface layer (task 6.1) maps these to HTTP + the error envelope
 * `{ error: { code, message, details, requestId } }`:
 *   - {@link InvalidBallotProofError}    → 422/400 (INVALID_BALLOT_PROOF)
 *   - {@link MalformedCiphertextError}   → 400    (MALFORMED_CIPHERTEXT)
 *   - {@link IdentityLinkageDeniedError} → 403    (IDENTITY_LINKAGE_DENIED)
 *
 * User-facing messages are in Thai (codes/identifiers stay English).
 * Pure TypeScript — no framework / IO imports.
 */
import { AppError, AppErrorOptions, ErrorCode } from "../../../core/domain";

/**
 * The disjunctive Chaum-Pedersen proof attached to a ballot failed
 * verification — the ciphertext is not proven to encode an allowed value
 * (e.g. a value outside `{0,1}` or more than `maxSelections`). The verifier is
 * fail-closed: any non-`true` result becomes this error (P-VC4 soundness).
 */
export class InvalidBallotProofError extends AppError {
  constructor(message = "บัตรเข้ารหัสไม่ผ่านการพิสูจน์ความถูกต้อง (proof ไม่สมเหตุสมผล)", options: AppErrorOptions = {}) {
    super(ErrorCode.VALIDATION, message, options);
  }
}

/**
 * A serialized ElGamal ciphertext (or its public key / proof envelope) was
 * structurally malformed — a point failed to decode, was off-curve, or a field
 * was missing. Distinct from {@link InvalidBallotProofError} (which decodes
 * cleanly but fails the relation). Never leaks plaintext.
 */
export class MalformedCiphertextError extends AppError {
  constructor(message = "ไม่สามารถถอดรูปบัตรเข้ารหัสได้ (รูปแบบ ciphertext/proof ไม่ถูกต้อง)", options: AppErrorOptions = {}) {
    super(ErrorCode.VALIDATION, message, options);
  }
}

/**
 * An attempt was made to associate a voter identity with a ciphertext /
 * voteToken. vote-crypto is unlinkable BY DESIGN (US-012): it never stores or
 * derives a mapping between identity and vote content. The
 * {@link IdentityLinkageGuard} denies every such attempt with this error so the
 * application/infra can fail-closed (and audit) before any cross-reference.
 */
export class IdentityLinkageDeniedError extends AppError {
  constructor(message = "ปฏิเสธการเชื่อมโยงตัวตนกับบัตรเข้ารหัส (unlinkability — US-012)", options: AppErrorOptions = {}) {
    super(ErrorCode.FORBIDDEN, message, options);
  }
}
