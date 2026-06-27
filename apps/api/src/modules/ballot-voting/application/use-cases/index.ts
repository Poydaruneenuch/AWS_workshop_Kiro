/**
 * Barrel for ballot-voting application use cases. Pure TypeScript — no
 * framework / IO imports. Use cases orchestrate the flow via ports + domain.
 */
export { LoadBallot, BALLOT_FLOW_TOTAL_STEPS } from "./load-ballot";
export type {
  LoadBallotRequest,
  LoadBallotResult,
  LoadBallotDeps,
  BallotView,
  BallotCandidateView,
  BallotStep,
} from "./load-ballot";

export { SelectChoices } from "./select-choices";
export type {
  SelectChoicesRequest,
  SelectChoicesResult,
  SelectChoicesDeps,
} from "./select-choices";

export { ReviewBallot, NO_VOTE } from "./review-ballot";
export type {
  ReviewBallotRequest,
  ReviewBallotResult,
  ReviewBallotDeps,
  BallotSummary,
  ChosenCandidate,
} from "./review-ballot";

export { ConfirmBallot } from "./confirm-ballot";
export type {
  ConfirmBallotRequest,
  ConfirmBallotResult,
  ConfirmBallotDeps,
} from "./confirm-ballot";

export { GetReceipt } from "./get-receipt";
export type { GetReceiptRequest, GetReceiptResult, GetReceiptDeps } from "./get-receipt";
