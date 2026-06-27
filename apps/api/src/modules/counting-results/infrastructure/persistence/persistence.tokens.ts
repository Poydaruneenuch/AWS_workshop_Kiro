/**
 * Dependency-injection tokens for the counting-results persistence
 * infrastructure (`modules/counting-results/infrastructure/persistence`).
 *
 * The composition root (Wave 6 / Phase 6) binds these to the Prisma-backed
 * adapters so the application layer (SubmitDecryptionKeyShare / TallyVotes /
 * PublishResults / GetResults) depends only on the abstract repository ports,
 * preserving the Clean Architecture dependency rule.
 *
 * Metadata-free `Symbol.for` tokens keep DI robust under vitest/esbuild, which
 * do not emit the design-time type metadata Nest's class-token DI relies on
 * (mirrors the vote-crypto / ballot-voting / election-admin token convention).
 */

/** Token bound to a `TallyResultRepository` implementation (PrismaTallyResultRepository). */
export const TALLY_RESULT_REPOSITORY = Symbol.for(
  "election.countingResults.tallyResultRepository",
);

/** Token bound to a `KeyShareRepository` implementation (PrismaKeyShareRepository). */
export const KEY_SHARE_REPOSITORY = Symbol.for(
  "election.countingResults.keyShareRepository",
);
