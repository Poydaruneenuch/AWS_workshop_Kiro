/**
 * Dependency-injection tokens for the ballot-voting cache infrastructure
 * (`modules/ballot-voting/infrastructure/cache`).
 *
 * The composition root (Phase 5) binds {@link BALLOT_DRAFT_STORE} to the
 * concrete {@link RedisBallotDraftStore} so the application layer (SelectChoices
 * / ReviewBallot / ConfirmBallot) depends only on the abstract
 * `BallotDraftPort` — preserving the Clean Architecture dependency rule.
 *
 * Using a metadata-free `Symbol.for` token keeps DI robust under vitest/esbuild,
 * which do not emit the design-time type metadata Nest's class-token DI relies
 * on (mirrors the election-admin / voter-registration token convention).
 */

/** Token bound to a `BallotDraftPort` implementation (RedisBallotDraftStore). */
export const BALLOT_DRAFT_STORE = Symbol.for("election.ballotVoting.ballotDraftStore");
