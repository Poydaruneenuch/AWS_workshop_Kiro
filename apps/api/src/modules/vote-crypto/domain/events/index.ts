/**
 * Barrel for vote-crypto domain events. Pure TypeScript.
 *
 * Event names follow `[domain].[entity].[action]` (lower-kebab):
 *   - crypto.vote.submitted  (payload carries ONLY { voteToken, occurredAt })
 */
export { CryptoVoteSubmittedEvent } from "./crypto-vote-submitted.event";
export type { CryptoVoteSubmittedPayload, CryptoVoteSubmittedEnvelope } from "./crypto-vote-submitted.event";
