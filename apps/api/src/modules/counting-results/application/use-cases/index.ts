/**
 * Barrel for counting-results application use cases. Pure TypeScript — no
 * framework / IO imports.
 */
export { SubmitDecryptionKeyShare } from "./submit-decryption-key-share";
export type {
  SubmitDecryptionKeyShareRequest,
  SubmitDecryptionKeyShareResult,
  SubmitDecryptionKeyShareDeps,
  SubmitKeySharePartial,
} from "./submit-decryption-key-share";

export { TallyVotes } from "./tally-votes";
export type { TallyVotesRequest, TallyVotesResult, TallyVotesDeps } from "./tally-votes";

export { PublishResults } from "./publish-results";
export type {
  PublishResultsRequest,
  PublishResultsResult,
  PublishResultsDeps,
} from "./publish-results";

export { VerifyVoteInclusion } from "./verify-vote-inclusion";
export type {
  VerifyVoteInclusionRequest,
  VerifyVoteInclusionResult,
  VerifyVoteInclusionDeps,
} from "./verify-vote-inclusion";

export { GetResults } from "./get-results";
export type { GetResultsRequest, GetResultsDeps } from "./get-results";
