/**
 * External ACL mock adapters + contract-test scaffolding (task 11.2).
 * Test infrastructure only — in-memory, deterministic, configurable.
 */

export { InMemoryCivilRegistry } from "./civil-registry.mock";
export type { CivilRegistryRecord, InMemoryCivilRegistryOptions } from "./civil-registry.mock";

export { InMemoryDigitalId } from "./digital-id.mock";
export type { InMemoryDigitalIdOptions } from "./digital-id.mock";

export { InMemoryCentralPolling } from "./central-polling.mock";
export type { InMemoryCentralPollingOptions } from "./central-polling.mock";

// NOTE: the vitest-based contract-test helpers (`run*PortContract`) are
// intentionally NOT re-exported here. This barrel is imported by production
// composition roots (e.g. IdentityAuthModule's NdidDigitalIdAdapter default,
// voter-registration stubs) — pulling `./contract` would drag `vitest` into the
// runtime bundle and crash `node dist/main.js`. Test files import the helpers
// directly from `./contract`.
