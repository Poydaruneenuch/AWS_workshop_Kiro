/**
 * Dependency-injection tokens for the voter-registration external ACL adapters
 * (`modules/voter-registration/infrastructure/external`).
 *
 * The composition root (the voter-registration NestJS module) binds these
 * symbols so the application layer / use cases depend only on the canonical
 * shared-kernel port interfaces (`CivilRegistryPort`, `CentralPollingPort`)
 * without importing the concrete stub adapters — preserving the Clean
 * Architecture dependency rule (D3-1).
 */

/**
 * Token bound to a `CivilRegistryPort` implementation
 * ({@link StubCivilRegistryAdapter} today; a real REST/mTLS client later).
 */
export const CIVIL_REGISTRY_PORT = Symbol.for(
  "election.voterRegistration.civilRegistryPort",
);

/**
 * Token bound to a `CentralPollingPort` implementation
 * ({@link StubCentralPollingAdapter} today; a real client later).
 */
export const CENTRAL_POLLING_PORT = Symbol.for(
  "election.voterRegistration.centralPollingPort",
);
