/**
 * counting-results/interface — inbound adapters (NestJS) for the
 * counting-results HTTP surface (Clean Architecture interface layer).
 *
 * Exposes the {@link CountingResultsController} (`/api/v1/counting/...`) and its
 * request DTO schemas + error mapping. The controller depends only on the
 * application use cases + foundation building blocks; port → adapter wiring
 * happens in the counting-results NestJS module composition root.
 */
export * from "./http";
