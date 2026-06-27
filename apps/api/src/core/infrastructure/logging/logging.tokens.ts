/**
 * DI token for the {@link Logger} port (Clean Architecture composition root).
 *
 * The port contract is pure TypeScript (`core/application` / shared-types); this
 * token is the framework-facing binding used by NestJS providers to inject the
 * concrete {@link PinoLogger} adapter. Lives in infrastructure because that is
 * where the adapter binding belongs — inbound adapters (`core/interface`) inject
 * the port via this token.
 */
export const LOGGER = Symbol.for("election.core.logger");
