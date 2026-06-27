/**
 * RegistrationStatus — lifecycle state of an {@link OnlineRegistration}.
 *
 * Online registration is a single terminal fact: once created it is REGISTERED.
 * (data-model.md — OnlineRegistration.status). Pure TypeScript — no framework /
 * IO imports.
 */

/** States of the {@link OnlineRegistration} aggregate. */
export enum RegistrationStatus {
  /** The voter is registered to vote online for the election. */
  REGISTERED = "REGISTERED",
}
