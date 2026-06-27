/**
 * Audit infrastructure adapters (core/infrastructure/audit).
 *
 * Append-only audit log with a tamper-evident hash chain
 * (`entryHash = hash(prevHash + canonical(payload))`):
 *   - a pure, framework/IO-free hash-chain core (`audit-hash-chain`) verified by
 *     the P1 property suite;
 *   - a Postgres-backed {@link AuditWriter} adapter (HashChainAuditWriter);
 *   - a system {@link Clock} adapter (SystemClock);
 *   - an {@link AuditEventSubscriber} routing significant domain events into the
 *     audit log.
 *
 * Wire via `AuditModule.forRoot()`.
 */
export {
  AUDIT_HASH_ALGORITHM,
  GENESIS_HASH,
  canonicalize,
  computeEntryHash,
  buildAuditChain,
  verifyChain,
  appendToChain,
  type AuditChainPayload,
  type AuditChainEntry,
} from "./audit-hash-chain";
export { SystemClock } from "./system.clock";
export { HashChainAuditWriter } from "./hash-chain-audit.writer";
export {
  AuditEventSubscriber,
  DEFAULT_AUDITED_EVENT_PATTERNS,
} from "./audit-event-subscriber";
export { AuditModule, type AuditModuleOptions } from "./audit.module";
export { AUDIT_WRITER, CLOCK, AUDITED_EVENT_PATTERNS } from "./audit.tokens";
