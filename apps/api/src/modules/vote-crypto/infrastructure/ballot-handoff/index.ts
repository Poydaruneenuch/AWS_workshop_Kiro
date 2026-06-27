/**
 * vote-crypto ballot-handoff infrastructure
 * (`modules/vote-crypto/infrastructure/ballot-handoff`).
 *
 * Implements ballot-voting's `BallotConfirmationConsumerPort`: encrypts a
 * confirmed sealed ballot (interim server-side, Risk #2) and submits it via
 * `SubmitEncryptedVote` (D3-9). Wire at the composition root via the
 * {@link VOTE_CRYPTO_BALLOT_CONSUMER} token (aliasing ballot-voting's
 * `BALLOT_CONFIRMATION_CONSUMER` to it, replacing the Noop stub).
 */
export {
  VoteCryptoBallotConfirmationConsumer,
  DEFAULT_ALLOWED_MAX,
  INDICATOR_ALLOWED,
  type VoteCryptoBallotConfirmationConsumerDeps,
  type VoteCryptoHandoffLogger,
} from "./vote-crypto-ballot-confirmation-consumer";
export {
  ElectionConfigCandidateOrdering,
  type CandidateOrderingPort,
  type DistrictCandidateOrdering,
  type OrderingCandidateView,
  type OrderingCandidateSource,
} from "./candidate-ordering-port";
export { VOTE_CRYPTO_BALLOT_CONSUMER } from "./ballot-handoff.tokens";
