import { describe, it, expect } from "vitest";
import { entryHash, leafHash, hashToHex, hexToHash, GENESIS_PREV } from "@election/crypto";

import { GENESIS_PREV_HEX, ImmutableLogEntry } from "../immutable-log-entry";

describe("ImmutableLogEntry factory", () => {
  it("GENESIS_PREV_HEX is the hex of the crypto genesis predecessor (64 zeros)", () => {
    expect(GENESIS_PREV_HEX).toBe(hashToHex(GENESIS_PREV));
    expect(GENESIS_PREV_HEX).toBe("0".repeat(64));
  });

  it("create computes leafHash + entryHash via @election/crypto", () => {
    const payload = new TextEncoder().encode("vote-leaf-payload");
    const createdAt = new Date("2026-06-25T09:00:00.000Z");
    const entry = ImmutableLogEntry.create({
      sequence: 1n,
      voteToken: "vt-1",
      prevHashHex: GENESIS_PREV_HEX,
      payload,
      createdAt,
    });

    const expectedLeaf = hashToHex(leafHash(payload));
    const expectedEntry = hashToHex(entryHash(hexToHash(GENESIS_PREV_HEX), leafHash(payload)));
    expect(entry.sequence).toBe(1n);
    expect(entry.voteToken).toBe("vt-1");
    expect(entry.prevHash).toBe(GENESIS_PREV_HEX);
    expect(entry.leafHash).toBe(expectedLeaf);
    expect(entry.entryHash).toBe(expectedEntry);
  });

  it("chains a second entry off the first's entryHash", () => {
    const first = ImmutableLogEntry.create({
      sequence: 1n,
      voteToken: "vt-1",
      prevHashHex: GENESIS_PREV_HEX,
      payload: new TextEncoder().encode("a"),
      createdAt: new Date(0),
    });
    const second = ImmutableLogEntry.create({
      sequence: 2n,
      voteToken: "vt-2",
      prevHashHex: first.entryHash,
      payload: new TextEncoder().encode("b"),
      createdAt: new Date(0),
    });
    expect(second.prevHash).toBe(first.entryHash);
  });

  it("rehydrate trusts stored hex + exposes a string-keyed view", () => {
    const entry = ImmutableLogEntry.rehydrate({
      sequence: 7n,
      voteToken: "vt-7",
      leafHash: "ab",
      prevHash: "cd",
      entryHash: "ef",
      createdAt: new Date("2026-06-25T09:00:00.000Z"),
    });
    expect(entry.toView()).toEqual({
      sequence: "7",
      voteToken: "vt-7",
      leafHash: "ab",
      prevHash: "cd",
      entryHash: "ef",
      createdAt: "2026-06-25T09:00:00.000Z",
    });
  });
});
