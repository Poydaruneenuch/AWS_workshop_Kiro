/**
 * Barrel for voter-registration application use cases. Pure TypeScript — no
 * framework / IO imports. Use cases orchestrate the flow via ports + domain.
 */
export { CheckEligibility } from "./check-eligibility";
export type {
  CheckEligibilityRequest,
  CheckEligibilityResult,
  CheckEligibilityDeps,
} from "./check-eligibility";

export { RegisterOnlineVoting } from "./register-online-voting";
export type {
  RegisterOnlineVotingRequest,
  RegisterOnlineVotingResult,
  RegisterOnlineVotingDeps,
} from "./register-online-voting";

export { CheckDoubleVote } from "./check-double-vote";
export type { CheckDoubleVoteDeps } from "./check-double-vote";

export { MarkVoteCast } from "./mark-vote-cast";
export type {
  MarkVoteCastRequest,
  MarkVoteCastResult,
  MarkVoteCastDeps,
} from "./mark-vote-cast";

export { ReconcilePendingVotes } from "./reconcile-pending-votes";
export type {
  ReconcilePendingVotesRequest,
  ReconcilePendingVotesResult,
  ReconcilePendingVotesDeps,
} from "./reconcile-pending-votes";
