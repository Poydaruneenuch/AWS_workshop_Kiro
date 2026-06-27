/**
 * Barrel for ballot-voting application ports. Pure TypeScript — no framework /
 * IO imports.
 *
 * Consumed upstream contract (owned by election-admin, re-exported here so this
 * unit's port surface is complete — mirrors voter-registration re-exporting the
 * shared-kernel ACL ports):
 *   - ElectionConfigQueryPort (+ CandidateView, PollStatusView)
 *
 * Consumed unit-local ports (implemented by infrastructure in Phase 3):
 *   - BallotDraftPort           (Redis draft selections)
 *   - BallotSessionRepository    (durable session, unique(voterId, electionId))
 *   - VotingReceiptRepository    (durable receipt)
 *   - SealedBallotRepository     (transient sealed selections)
 *
 * Provided-for-downstream port (vote-crypto implements; Noop stub in Phase 4):
 *   - BallotConfirmationConsumerPort
 */

// Consumed upstream contract (re-exported from election-admin).
export type {
  ElectionConfigQueryPort,
  CandidateView,
  PollStatusView,
} from "./election-config-query-port";

// Consumed unit-local ports.
export type { BallotDraftPort, BallotDraft, BallotChoice } from "./ballot-draft-port";
export type {
  BallotSessionRepository,
  BallotSessionInsertResult,
} from "./ballot-session-repository";
export type {
  VotingReceiptRepository,
  VotingReceiptInsertResult,
} from "./voting-receipt-repository";
export type { SealedBallotRepository, SealedBallot } from "./sealed-ballot-repository";

// Provided-for-downstream port (vote-crypto implements later).
export type {
  BallotConfirmationConsumerPort,
  BallotConfirmationResult,
  BallotConfirmationReceiptRef,
} from "./ballot-confirmation-consumer-port";
