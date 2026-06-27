/**
 * Dependency-injection tokens for the audit infrastructure
 * (core/infrastructure/audit).
 *
 * Application / interface code depends on the abstract `AuditWriter` / `Clock`
 * ports via these symbols rather than the concrete Prisma-backed writer or the
 * system clock adapter — preserving the Clean Architecture dependency rule.
 */

/** Token bound to the {@link AuditWriter} port (HashChainAuditWriter adapter). */
export const AUDIT_WRITER = Symbol.for("election.core.auditWriter");

/** Token bound to the {@link Clock} port (SystemClock adapter). */
export const CLOCK = Symbol.for("election.core.clock");

/** Token bound to the configured list of audited event-name patterns. */
export const AUDITED_EVENT_PATTERNS = Symbol.for(
  "election.core.auditedEventPatterns",
);
