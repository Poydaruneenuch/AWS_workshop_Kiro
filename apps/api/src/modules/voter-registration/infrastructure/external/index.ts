/**
 * voter-registration external ACL adapters
 * (`modules/voter-registration/infrastructure/external`).
 *
 * Production-shaped, deterministic stub Anti-Corruption Layer adapters for the
 * national Civil Registry (ทะเบียนราษฎร์) and the Central Polling System
 * (ระบบคูหากลาง) — no real spec/credentials exist yet (design Risk #1, D3-1).
 * They implement the canonical shared-kernel port contracts and carry the
 * production resilience behaviour (Central Polling's 2s timeout → fallback,
 * idempotent marks), so swapping in real clients later is a wiring change only.
 *
 * Wire at the composition root via the {@link CIVIL_REGISTRY_PORT} /
 * {@link CENTRAL_POLLING_PORT} tokens.
 */
export {
  StubCivilRegistryAdapter,
  STUB_MINIMUM_VOTING_AGE,
  type StubCivilRegistryAdapterOptions,
  type StubCivilRegistryRecord,
} from "./stub-civil-registry.adapter";
export {
  StubCentralPollingAdapter,
  DEFAULT_CENTRAL_POLLING_TIMEOUT_MS,
  type StubCentralPollingAdapterOptions,
} from "./stub-central-polling.adapter";
export { CIVIL_REGISTRY_PORT, CENTRAL_POLLING_PORT } from "./external.tokens";
