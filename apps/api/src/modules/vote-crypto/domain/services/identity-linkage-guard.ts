/**
 * IdentityLinkageGuard — pure domain policy that DENIES any attempt to associate
 * a voter identity with a ciphertext / voteToken (US-012.3).
 *
 * vote-crypto is unlinkable by design: there is no legitimate path that links
 * identity to vote content, so this guard returns
 * `err(IdentityLinkageDeniedError)` for EVERY attempt. The application/infra
 * call it as a fail-closed gate (and audit the denial) before any cross-reference.
 *
 * To preserve unlinkability, the guard does NOT echo the identity value: only
 * the opaque `voteToken` and a non-identifying `reason` are carried in the
 * error details.
 *
 * Pure TypeScript — no framework / IO imports.
 */
import { Result, err } from "../../../../core/domain";
import { AppError } from "../../../../core/domain";

import { IdentityLinkageDeniedError } from "../errors";

/** A request to cross-reference an identity with an encrypted vote. */
export interface IdentityLinkageAttempt {
  /** The opaque vote token the caller tried to link. */
  readonly voteToken: string;
  /** Name of the identity field involved (e.g. "voterId") — NOT its value. */
  readonly identityField: string;
  /** Optional non-identifying reason / context for the audit trail. */
  readonly reason?: string;
}

/** Pure guard enforcing the unlinkability policy (always denies). */
export const IdentityLinkageGuard = {
  /**
   * Evaluates a linkage attempt. ALWAYS denies — returns
   * `err(IdentityLinkageDeniedError)` carrying only the opaque token, the
   * attempted field name, and an optional reason (never the identity value).
   */
  evaluate(attempt: IdentityLinkageAttempt): Result<never, AppError> {
    return err(
      new IdentityLinkageDeniedError(undefined, {
        details: {
          voteToken: attempt.voteToken,
          identityField: attempt.identityField,
          ...(attempt.reason === undefined ? {} : { reason: attempt.reason }),
        },
      }),
    );
  },
} as const;
