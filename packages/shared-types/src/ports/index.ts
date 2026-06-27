/**
 * Application port interfaces — the stable contract every unit programs against.
 * Implemented only by the infrastructure layer (Clean Architecture). Pure TS.
 */
export type { Logger, LogLevel, LogContext } from "./logger";
export type { EventBus, EventHandler, Subscription } from "./event-bus";
export type { AuditWriter, AuditRecord, AuditRecordInput } from "./audit-writer";
export type { Clock } from "./clock";
export type { SecretsProvider } from "./secrets-provider";
export type { CryptoService } from "./crypto-service";
export type { UnitOfWork, TransactionContext } from "./unit-of-work";
export type { CacheStore, CacheSetOptions, CacheIncrOptions } from "./cache-store";

// External-system ACL port interfaces (integration.md — Civil Registry,
// Digital ID ThaiD/NDID, Central Polling). Implemented by infrastructure ACL adapters.
export * from "./external";
