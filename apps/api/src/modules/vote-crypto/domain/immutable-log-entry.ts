/**
 * ImmutableLogEntry — one link in the append-only, tamper-evident encrypted-vote
 * log (US-011.3). Identity-based domain entity keyed by `sequence`.
 *
 * Linkage (mirrors `@election/crypto` HashChain):
 *   leafHash  = SHA-256(leaf-domain ‖ payload)            (payload = vote leaf bytes)
 *   entryHash = SHA-256(prevHash ‖ leafHash)              (chains to the predecessor)
 * The first entry chains off the fixed genesis predecessor ({@link GENESIS_PREV_HEX}).
 * Hashes are stored/compared as lowercase-hex strings.
 *
 * The {@link ImmutableLogEntry.create} factory computes `leafHash`/`entryHash`
 * via `@election/crypto`; {@link ImmutableLogEntry.rehydrate} trusts persisted
 * hex (integrity is re-checked by {@link ImmutableLogChain.verifyChain}).
 *
 * Pure TypeScript — no framework / IO imports.
 */
import { entryHash as chainEntryHash, leafHash as merkleLeafHash, hashToHex, hexToHash, GENESIS_PREV } from "@election/crypto";

import { Entity } from "../../../core/domain";

/** Genesis predecessor hash as lowercase-hex (64 zeros) for the first entry. */
export const GENESIS_PREV_HEX: string = hashToHex(GENESIS_PREV);

/** Inputs to compute a fresh log entry from a vote's leaf payload. */
export interface ImmutableLogEntryCreateInput {
  /** 1-based, strictly increasing ordering key. */
  readonly sequence: bigint;
  /** The opaque vote token this entry refers to. */
  readonly voteToken: string;
  /** Predecessor `entryHash` (hex); {@link GENESIS_PREV_HEX} for the first entry. */
  readonly prevHashHex: string;
  /** Canonical leaf payload bytes (e.g. `EncryptedVote.toLeafPayload()`). */
  readonly payload: Uint8Array;
  /** When the entry was appended. */
  readonly createdAt: Date;
}

/** Fields of a persisted entry, rehydrated as-is (hex hashes trusted). */
export interface ImmutableLogEntryProps {
  readonly sequence: bigint;
  readonly voteToken: string;
  readonly leafHash: string;
  readonly prevHash: string;
  readonly entryHash: string;
  readonly createdAt: Date;
}

/** An append-only log entry (entity; identity = `sequence`). */
export class ImmutableLogEntry extends Entity<bigint> {
  private readonly _voteToken: string;
  private readonly _leafHash: string;
  private readonly _prevHash: string;
  private readonly _entryHash: string;
  private readonly _createdAt: Date;

  private constructor(props: ImmutableLogEntryProps) {
    super(props.sequence);
    this._voteToken = props.voteToken;
    this._leafHash = props.leafHash;
    this._prevHash = props.prevHash;
    this._entryHash = props.entryHash;
    this._createdAt = new Date(props.createdAt.getTime());
  }

  /**
   * Computes a fresh entry from a vote's leaf payload, deriving `leafHash` and
   * `entryHash` via `@election/crypto` (domain-separated SHA-256 + hash chain).
   */
  static create(input: ImmutableLogEntryCreateInput): ImmutableLogEntry {
    const leafBytes = merkleLeafHash(input.payload);
    const entryBytes = chainEntryHash(hexToHash(input.prevHashHex), leafBytes);
    return new ImmutableLogEntry({
      sequence: input.sequence,
      voteToken: input.voteToken,
      leafHash: hashToHex(leafBytes),
      prevHash: input.prevHashHex,
      entryHash: hashToHex(entryBytes),
      createdAt: input.createdAt,
    });
  }

  /** Rehydrates a persisted entry from its stored hex hashes (records nothing). */
  static rehydrate(props: ImmutableLogEntryProps): ImmutableLogEntry {
    return new ImmutableLogEntry(props);
  }

  /** Ordering key (the entity identity). */
  get sequence(): bigint {
    return this._id;
  }

  /** The opaque vote token this entry refers to. */
  get voteToken(): string {
    return this._voteToken;
  }

  /** `SHA-256(leaf-domain ‖ payload)` as hex (the Merkle leaf). */
  get leafHash(): string {
    return this._leafHash;
  }

  /** Predecessor `entryHash` as hex. */
  get prevHash(): string {
    return this._prevHash;
  }

  /** `SHA-256(prevHash ‖ leafHash)` as hex (this entry's chain hash). */
  get entryHash(): string {
    return this._entryHash;
  }

  /** When the entry was appended. */
  get createdAt(): Date {
    return new Date(this._createdAt.getTime());
  }

  /** Plain serializable projection of the entry's hex fields. */
  toView(): { sequence: string; voteToken: string; leafHash: string; prevHash: string; entryHash: string; createdAt: string } {
    return {
      sequence: this._id.toString(),
      voteToken: this._voteToken,
      leafHash: this._leafHash,
      prevHash: this._prevHash,
      entryHash: this._entryHash,
      createdAt: this._createdAt.toISOString(),
    };
  }
}
