/**
 * @election/shared-types — shared kernel.
 *
 * Stable contract consumed by every domain unit (apps/api modules) and the web
 * app. Exposes:
 *   - shared kernel value types  (VoterRef, DistrictCode, ElectionRef)
 *   - domain event schema base   (DomainEventEnvelope, ActorType, event-name helpers)
 *   - application port interfaces (Logger, EventBus, AuditWriter, Clock,
 *                                  SecretsProvider, CryptoService, UnitOfWork, CacheStore)
 *   - external ACL port interfaces (CivilRegistryPort, DigitalIdPort,
 *                                  CentralPollingPort)
 *
 * Pure TypeScript — no framework / IO imports, so the inner Clean Architecture
 * layers (domain/application) can depend on it freely.
 */
export const SHARED_TYPES_PACKAGE = "@election/shared-types" as const;

export * from "./kernel";
export * from "./events";
export * from "./ports";
