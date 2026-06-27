/**
 * public-dashboard/interface — inbound adapters (NestJS) for the
 * public-dashboard HTTP surface (Clean Architecture interface layer).
 *
 * Exposes the {@link DashboardController} (`/api/v1/dashboard/...`), its
 * `:electionId` param DTO schema, and the SSE stream-options token. The
 * controller depends only on the application use cases + foundation building
 * blocks; port → adapter wiring happens in the public-dashboard NestJS module
 * composition root.
 */
export * from "./http";
