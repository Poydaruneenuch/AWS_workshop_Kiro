/**
 * voter-registration/interface — inbound adapters (NestJS) for the
 * authenticated-voter + EC-admin surface (Clean Architecture interface layer).
 *
 * Exposes the {@link VoterRegistrationController} (eligibility / registrations /
 * me) and the {@link ReconciliationAdminController} (admin reconcile), plus their
 * request DTO schemas, interface-layer HTTP errors, and the DI tokens the
 * composition root binds. The controllers depend only on the application use
 * cases / ports + foundation building blocks; port → adapter wiring happens in
 * the voter-registration NestJS module.
 */
export * from "./http";
