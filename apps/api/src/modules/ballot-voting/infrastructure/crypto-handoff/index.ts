/**
 * ballot-voting crypto-handoff infrastructure
 * (`modules/ballot-voting/infrastructure/crypto-handoff`).
 *
 * The forward-compatible hand-off to vote-crypto (decision D3-5, Risk #1):
 *   - {@link NoopBallotConfirmationConsumer} — safe no-op `BallotConfirmationConsumerPort`
 *     stub (accepts + returns; never persists or leaks vote content) until
 *     vote-crypto is built; wire via {@link BALLOT_CONFIRMATION_CONSUMER}.
 *   - {@link electionConfigQueryBinding} — aliases this unit's
 *     {@link ELECTION_CONFIG_QUERY} token to the election-admin-provided port (D3-3).
 */
export {
  NoopBallotConfirmationConsumer,
  type BallotHandoffLogger,
  type NoopBallotConfirmationConsumerOptions,
} from "./noop-ballot-confirmation-consumer";
export {
  BALLOT_CONFIRMATION_CONSUMER,
  ELECTION_CONFIG_QUERY,
} from "./crypto-handoff.tokens";
export {
  electionConfigQueryBinding,
  ELECTION_ADMIN_CONFIG_QUERY,
} from "./election-config-query.binding";
