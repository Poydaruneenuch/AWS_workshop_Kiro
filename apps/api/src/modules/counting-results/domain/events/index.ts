/**
 * Barrel for counting-results domain events. Pure TypeScript.
 *
 * Event names follow `[domain].[entity].[action]` (lower-kebab):
 *   - counting.votes.tallied      (payload { electionId, talliedAt })
 *   - counting.results.published  (payload { electionId, publishedAt })
 */
export { VotesTalliedEvent } from "./votes-tallied.event";
export type { VotesTalliedPayload, VotesTalliedEnvelope } from "./votes-tallied.event";

export { ResultsPublishedEvent } from "./results-published.event";
export type { ResultsPublishedPayload, ResultsPublishedEnvelope } from "./results-published.event";
