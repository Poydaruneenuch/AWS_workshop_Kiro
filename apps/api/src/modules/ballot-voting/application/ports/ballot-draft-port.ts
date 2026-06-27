/**
 * BallotDraftPort (consumed) — ephemeral storage for a voter's *draft*
 * selections before they confirm (US-008). Implemented by a Redis-backed
 * adapter in infrastructure (Phase 3) with a short TTL (~15 minutes), keyed by
 * `ballotSessionId` (data-model.md — `bv:draft:{ballotSessionId}`, D3-2).
 *
 * Drafts are mutable and never durable: confirming a ballot consumes the draft
 * (sealed + deleted), and an abandoned draft simply expires. The application
 * layer programs against this interface only.
 *
 * Pure TypeScript — no framework / IO imports.
 */

import type { BallotKind } from "../../domain";

/**
 * A single per-ballot draft choice as submitted by the voter: the picked
 * candidate ids on that ballot, plus the explicit abstain flag. This is the raw
 * choice shape shared by the select request, the stored draft, and the sealed
 * payload — the domain {@link BallotSelection} is derived from it.
 */
export interface BallotChoice {
  /** Which ballot this choice is for. */
  readonly kind: BallotKind;
  /** Candidate ids picked on this ballot (opaque). */
  readonly candidateIds: readonly string[];
  /** Whether the voter explicitly abstained on this ballot. */
  readonly noVote: boolean;
}

/** A voter's stored draft selections for a ballot session. */
export interface BallotDraft {
  /** The ballot session the draft belongs to (the storage key). */
  readonly ballotSessionId: string;
  /** Per-ballot draft choices. */
  readonly choices: readonly BallotChoice[];
  /** When the draft was last saved (ISO-8601). */
  readonly savedAt: string;
}

/** Ephemeral draft-selection store, keyed by `ballotSessionId`. */
export interface BallotDraftPort {
  /** Saves (overwrites) the draft for its `ballotSessionId`. */
  save(draft: BallotDraft): Promise<void>;

  /** Returns the draft for `ballotSessionId`, or `null` when none/expired. */
  get(ballotSessionId: string): Promise<BallotDraft | null>;

  /** Deletes the draft for `ballotSessionId` (idempotent). */
  delete(ballotSessionId: string): Promise<void>;
}
