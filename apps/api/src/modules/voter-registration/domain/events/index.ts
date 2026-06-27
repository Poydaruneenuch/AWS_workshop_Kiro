/**
 * Barrel for voter-registration domain events. Pure TypeScript.
 *
 * Event names follow `[domain].[entity].[action]` (lower-kebab segments):
 *   - registration.voter.registered-online
 *   - registration.vote.cast-recorded
 */
export { VoterRegisteredOnlineEvent } from "./voter-registered-online.event";
export type {
  VoterRegisteredOnlinePayload,
  VoterRegisteredOnlineEnvelope,
} from "./voter-registered-online.event";

export { VoteCastRecordedEvent } from "./vote-cast-recorded.event";
export type { VoteCastRecordedPayload, VoteCastRecordedEnvelope } from "./vote-cast-recorded.event";
