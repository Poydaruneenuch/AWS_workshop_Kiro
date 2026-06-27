/**
 * ballot-voting/application — use cases, unit-local ports, the re-exported
 * upstream election-config query port, application errors, and event-envelope
 * glue (Clean Architecture application layer).
 *
 * Pure TypeScript: depends only on the ballot-voting `domain`, the foundation
 * `core/domain` primitives, the shared-kernel port interfaces
 * (`@election/shared-types`), and the election-admin `ElectionConfigQueryPort`
 * type. No framework / IO imports (ESLint-enforced).
 *
 * Public surface:
 *   - Consumed upstream port: ElectionConfigQueryPort (+ CandidateView, PollStatusView)
 *   - Consumed unit-local ports: BallotDraftPort, BallotSessionRepository,
 *     VotingReceiptRepository, SealedBallotRepository
 *   - Provided-for-downstream port: BallotConfirmationConsumerPort (vote-crypto)
 *   - Use cases: LoadBallot, SelectChoices, ReviewBallot, ConfirmBallot, GetReceipt
 *   - Application errors: PollClosedError, NoSelectionPendingError
 *   - Event-envelope mapping helper (toEventEnvelope) + selection mapper
 */

// Ports (consumed upstream + unit-local + provided-for-downstream contracts).
export type {
  ElectionConfigQueryPort,
  CandidateView,
  PollStatusView,
  BallotDraftPort,
  BallotDraft,
  BallotChoice,
  BallotSessionRepository,
  BallotSessionInsertResult,
  VotingReceiptRepository,
  SealedBallotRepository,
  SealedBallot,
  BallotConfirmationConsumerPort,
} from "./ports";

// Use cases.
export {
  LoadBallot,
  SelectChoices,
  ReviewBallot,
  ConfirmBallot,
  GetReceipt,
  NO_VOTE,
  BALLOT_FLOW_TOTAL_STEPS,
} from "./use-cases";
export type {
  LoadBallotRequest,
  LoadBallotResult,
  LoadBallotDeps,
  BallotView,
  BallotCandidateView,
  BallotStep,
  SelectChoicesRequest,
  SelectChoicesResult,
  SelectChoicesDeps,
  ReviewBallotRequest,
  ReviewBallotResult,
  ReviewBallotDeps,
  BallotSummary,
  ChosenCandidate,
  ConfirmBallotRequest,
  ConfirmBallotResult,
  ConfirmBallotDeps,
  GetReceiptRequest,
  GetReceiptResult,
  GetReceiptDeps,
} from "./use-cases";

// Application errors (orchestration-level; mapped to HTTP at the interface layer).
export { PollClosedError, NoSelectionPendingError } from "./errors";

// Application glue.
export { toEventEnvelope, BALLOT_SESSION_AGGREGATE_TYPE } from "./support/event-envelope";
export { toBallotSelection } from "./support/selection-mapper";
