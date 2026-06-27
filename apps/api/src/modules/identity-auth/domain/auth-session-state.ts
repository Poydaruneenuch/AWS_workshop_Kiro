/**
 * AuthSessionState — the authentication flow state machine.
 *
 *   PENDING_IDENTITY → IDENTITY_VERIFIED → OTP_SENT → AUTHENTICATED
 *                                                   ↘ LOCKED
 *
 * AUTHENTICATED and LOCKED are terminal. Pure TypeScript — no framework / IO.
 */

/** States of the {@link AuthSession} aggregate. */
export enum AuthSessionState {
  /** Created; awaiting Digital ID (OIDC) identity verification. */
  PENDING_IDENTITY = "PENDING_IDENTITY",
  /** Identity verified via OIDC; awaiting OTP dispatch. */
  IDENTITY_VERIFIED = "IDENTITY_VERIFIED",
  /** OTP challenge sent; awaiting OTP verification. */
  OTP_SENT = "OTP_SENT",
  /** OTP verified; session authenticated (terminal). */
  AUTHENTICATED = "AUTHENTICATED",
  /** Locked out after repeated OTP failures (terminal). */
  LOCKED = "LOCKED",
}

/** Terminal states that admit no further transitions. */
export const TERMINAL_AUTH_STATES: readonly AuthSessionState[] = [
  AuthSessionState.AUTHENTICATED,
  AuthSessionState.LOCKED,
] as const;

/** Whether a state is terminal. */
export function isTerminalAuthState(state: AuthSessionState): boolean {
  return TERMINAL_AUTH_STATES.includes(state);
}
