/**
 * Barrel for election-admin domain events. Pure TypeScript.
 *
 * Event names follow `[domain].[entity].[action]`:
 *   - admin.election.configured
 *   - admin.poll.opened
 *   - admin.poll.closed
 *   - admin.poll.paused
 *   - admin.poll.extended
 */
export { ElectionConfiguredEvent } from "./election-configured.event";
export type { ElectionConfiguredPayload, ElectionConfiguredEnvelope } from "./election-configured.event";

export { PollOpenedEvent } from "./poll-opened.event";
export type { PollOpenedPayload, PollOpenedEnvelope } from "./poll-opened.event";

export { PollClosedEvent } from "./poll-closed.event";
export type { PollClosedPayload, PollClosedEnvelope } from "./poll-closed.event";

export { PollPausedEvent } from "./poll-paused.event";
export type { PollPausedPayload, PollPausedEnvelope } from "./poll-paused.event";

export { PollExtendedEvent } from "./poll-extended.event";
export type { PollExtendedPayload, PollExtendedEnvelope } from "./poll-extended.event";
