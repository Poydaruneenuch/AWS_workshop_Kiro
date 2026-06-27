/**
 * election-admin/interface — inbound adapters (NestJS) for the EC-admin surface
 * (Clean Architecture interface layer).
 *
 * Exposes the {@link ElectionAdminController} (elections / candidates / schedule /
 * open / close / emergency) and the {@link MonitorController} (snapshot + SSE
 * stream), plus their request DTO schemas and the DI tokens the composition root
 * binds. The controllers depend only on the application use cases / ports +
 * foundation building blocks; port → adapter wiring happens in the election-admin
 * NestJS module.
 */
export * from "./http";
