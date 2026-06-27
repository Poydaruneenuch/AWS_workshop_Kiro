/**
 * Dependency-injection tokens for the ballot-voting crypto-handoff
 * infrastructure (`modules/ballot-voting/infrastructure/crypto-handoff`).
 *
 * The composition root (Phase 5) binds:
 *   - {@link BALLOT_CONFIRMATION_CONSUMER} → NoopBallotConfirmationConsumer
 *     (the `BallotConfirmationConsumerPort` stub; replaced by vote-crypto later)
 *   - {@link ELECTION_CONFIG_QUERY}        → the election-admin-provided
 *     `ElectionConfigQueryPort` (see `election-config-query.binding.ts`)
 *
 * so the application layer (ConfirmBallot / LoadBallot) depends only on the
 * abstract ports — preserving the Clean Architecture dependency rule.
 *
 * Metadata-free `Symbol.for` tokens keep DI robust under vitest/esbuild, which
 * do not emit the design-time type metadata Nest's class-token DI relies on
 * (mirrors the election-admin / voter-registration token convention).
 */

/**
 * Token bound to a `BallotConfirmationConsumerPort` implementation
 * (NoopBallotConfirmationConsumer now; vote-crypto's consumer later).
 */
export const BALLOT_CONFIRMATION_CONSUMER = Symbol.for(
  "election.ballotVoting.ballotConfirmationConsumer",
);

/**
 * ballot-voting-local token for the consumed `ElectionConfigQueryPort`. The
 * binding helper aliases it to the election-admin `ELECTION_CONFIG_QUERY`
 * provider (sync, in-process) so this unit reads election config/poll status
 * without crossing another unit's DB boundary (D3-3).
 */
export const ELECTION_CONFIG_QUERY = Symbol.for(
  "election.ballotVoting.electionConfigQuery",
);
