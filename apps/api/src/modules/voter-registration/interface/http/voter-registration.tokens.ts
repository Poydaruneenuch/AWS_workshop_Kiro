/**
 * Dependency-injection tokens for the voter-registration interface layer
 * (`modules/voter-registration/interface/http`).
 *
 * Kept here (rather than in the module file) so the controllers can `@Inject`
 * them without importing the composition root — avoiding a controller ↔ module
 * import cycle (mirrors election-admin's `election-admin.tokens.ts`). The module
 * (task 5.3) binds each symbol to the Prisma-backed adapter:
 *   - {@link REGISTRATION_REPOSITORY} → PrismaRegistrationRepository (RegistrationRepository)
 *   - {@link VOTE_CAST_REPOSITORY}    → PrismaVoteCastRepository    (VoteCastRepository)
 *
 * The provided cross-unit sync port (consumed by ballot-voting later) is also
 * declared here for discoverability:
 *   - {@link DOUBLE_VOTE_CHECK_PORT}  → CheckDoubleVote (DoubleVoteCheckPort)
 *
 * Using metadata-free symbol tokens keeps DI robust under vitest/esbuild, which
 * do not emit the design-time type metadata Nest's class-token DI relies on.
 */

/** Token bound to the `RegistrationRepository` impl (PrismaRegistrationRepository). */
export const REGISTRATION_REPOSITORY = Symbol.for(
  "election.voterRegistration.registrationRepository",
);

/** Token bound to the `VoteCastRepository` impl (PrismaVoteCastRepository). */
export const VOTE_CAST_REPOSITORY = Symbol.for(
  "election.voterRegistration.voteCastRepository",
);

/**
 * Token bound to the provided sync `DoubleVoteCheckPort` impl (CheckDoubleVote)
 * — exported by the module for ballot-voting to consume later (US-003 / US-004).
 */
export const DOUBLE_VOTE_CHECK_PORT = Symbol.for(
  "election.voterRegistration.doubleVoteCheckPort",
);
