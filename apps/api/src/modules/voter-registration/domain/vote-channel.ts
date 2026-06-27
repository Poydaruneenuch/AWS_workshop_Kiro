/**
 * VoteChannel — the channel through which a vote was cast.
 *
 * A voter may use the online system or a physical polling booth (hybrid model).
 * The channel is recorded on every {@link VoteCastStatus} so reconciliation can
 * detect a single voter casting through both channels (a double-vote attempt).
 *
 * Pure TypeScript — no framework / IO imports. (data-model.md — VoteCastStatus.channel)
 */

/** Channel a vote cast was recorded through. */
export enum VoteChannel {
  /** Cast through the online e-voting system. */
  ONLINE = "ONLINE",
  /** Cast at a physical polling booth (central polling). */
  BOOTH = "BOOTH",
}

/** All channels as a readonly tuple (stable iteration order). */
export const ALL_VOTE_CHANNELS: readonly VoteChannel[] = [VoteChannel.ONLINE, VoteChannel.BOOTH] as const;

/** Type guard: is the value a known {@link VoteChannel}? */
export function isVoteChannel(value: unknown): value is VoteChannel {
  return typeof value === "string" && (ALL_VOTE_CHANNELS as readonly string[]).includes(value);
}
