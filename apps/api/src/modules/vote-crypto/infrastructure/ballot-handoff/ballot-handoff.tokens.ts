/**
 * Dependency-injection tokens for the vote-crypto ballot-handoff infrastructure
 * (`modules/vote-crypto/infrastructure/ballot-handoff`).
 *
 * The composition root (Wave 6) binds {@link VOTE_CRYPTO_BALLOT_CONSUMER} to the
 * {@link VoteCryptoBallotConfirmationConsumer}, then aliases ballot-voting's
 * `BALLOT_CONFIRMATION_CONSUMER` token to it (`useExisting`) — replacing the
 * `NoopBallotConfirmationConsumer` stub so a confirmed ballot now flows into
 * `SubmitEncryptedVote` (D3-9). ballot-voting's application layer keeps
 * depending only on the abstract `BallotConfirmationConsumerPort`.
 *
 * Metadata-free `Symbol.for` tokens keep DI robust under vitest/esbuild, which
 * do not emit the design-time type metadata Nest's class-token DI relies on
 * (mirrors the ballot-voting / election-admin token convention).
 */

/**
 * Token bound to vote-crypto's `BallotConfirmationConsumerPort` implementation
 * ({@link VoteCryptoBallotConfirmationConsumer}).
 */
export const VOTE_CRYPTO_BALLOT_CONSUMER = Symbol.for(
  "election.voteCrypto.ballotConfirmationConsumer",
);
