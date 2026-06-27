/**
 * ballot-voting/interface — inbound adapters (NestJS) for the authenticated-voter
 * ballot surface (Clean Architecture interface layer).
 *
 * Exposes the {@link BallotController} (load / selections / review / confirm /
 * receipt), its request DTO schemas, interface-layer HTTP errors, the edge
 * district-context reader, and the DI token the composition root binds. The
 * controller depends only on the application use cases / ports + foundation
 * building blocks; port → adapter wiring happens in the ballot-voting NestJS
 * module.
 */
export * from "./http";
