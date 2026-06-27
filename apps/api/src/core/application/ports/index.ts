/**
 * Application ports barrel (Clean Architecture: application layer).
 *
 * These interfaces are the only way use cases reach the outside world; they are
 * implemented exclusively in `core/infrastructure`. Pure TypeScript — no
 * framework / IO imports.
 */
export type { Logger, LogLevel, LogContext } from "./logger";
export type { EventBus, EventHandler, Subscription } from "./event-bus";
export type { AuditWriter, AuditRecord, AuditRecordInput } from "./audit-writer";
export type { Clock } from "./clock";
export type { SecretsProvider } from "./secrets-provider";
export type { CryptoService } from "./crypto-service";
export type { UnitOfWork, TransactionContext } from "./unit-of-work";
export type { CacheStore, CacheSetOptions, CacheIncrOptions } from "./cache-store";
