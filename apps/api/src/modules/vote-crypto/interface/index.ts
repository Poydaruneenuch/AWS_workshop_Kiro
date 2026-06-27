/**
 * vote-crypto/interface — inbound adapters (NestJS) for the authenticated-voter
 * vote-crypto surface (Clean Architecture interface layer).
 *
 * Exposes the {@link VoteCryptoController} (`GET /api/v1/votes/encryption-key`)
 * and its request DTO schemas. The controller depends only on the application
 * use cases + foundation building blocks; port → adapter wiring happens in the
 * vote-crypto NestJS module composition root.
 */
export * from "./http";
