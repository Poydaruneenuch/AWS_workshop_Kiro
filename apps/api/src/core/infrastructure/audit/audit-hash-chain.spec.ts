/**
 * Unit tests for the pure audit hash-chain core (task 8.1, TDD).
 *
 * Example-based coverage complementing the P1 property suite
 * (`audit-chain.properties.spec.ts`): canonicalisation determinism, genesis
 * anchoring, and example tamper/insert/delete detection.
 */
import { describe, expect, it } from "vitest";

import {
  AUDIT_HASH_ALGORITHM,
  GENESIS_HASH,
  appendToChain,
  buildAuditChain,
  canonicalize,
  computeEntryHash,
  verifyChain,
  type AuditChainPayload,
} from "./audit-hash-chain";

const payload = (over: Partial<AuditChainPayload> = {}): AuditChainPayload => ({
  actorType: "SYSTEM",
  action: "VoteCastRecorded",
  occurredAt: "2026-06-25T00:00:00.000Z",
  ...over,
});

describe("audit hash-chain core", () => {
  it("uses sha256 with a 64-hex-char genesis hash", () => {
    expect(AUDIT_HASH_ALGORITHM).toBe("sha256");
    expect(GENESIS_HASH).toMatch(/^0{64}$/);
  });

  describe("canonicalize", () => {
    it("is stable under object key ordering", () => {
      const a = canonicalize({ b: 1, a: 2, c: { y: 1, x: 2 } });
      const b = canonicalize({ c: { x: 2, y: 1 }, a: 2, b: 1 });
      expect(a).toBe(b);
    });

    it("preserves unicode (Thai) content", () => {
      const s = canonicalize({ note: "เลือกตั้ง" });
      expect(JSON.parse(s)).toEqual({ note: "เลือกตั้ง" });
    });

    it("drops undefined fields so optional fields don't perturb the hash", () => {
      expect(canonicalize({ a: 1, b: undefined })).toBe(canonicalize({ a: 1 }));
    });
  });

  describe("computeEntryHash", () => {
    it("is deterministic for the same inputs", () => {
      const p = payload({ metadata: { region: "BKK-01" } });
      expect(computeEntryHash(GENESIS_HASH, p)).toBe(
        computeEntryHash(GENESIS_HASH, p),
      );
    });

    it("changes when the payload changes", () => {
      const base = computeEntryHash(GENESIS_HASH, payload());
      const changed = computeEntryHash(GENESIS_HASH, payload({ action: "X" }));
      expect(changed).not.toBe(base);
    });

    it("changes when the prevHash changes", () => {
      const p = payload();
      expect(computeEntryHash(GENESIS_HASH, p)).not.toBe(
        computeEntryHash("a".repeat(64), p),
      );
    });
  });

  describe("buildAuditChain / verifyChain", () => {
    it("anchors the first entry at the genesis hash", () => {
      const chain = buildAuditChain([payload()]);
      expect(chain[0].prevHash).toBe(GENESIS_HASH);
      expect(verifyChain(chain)).toBe(true);
    });

    it("links each entry's prevHash to the previous entryHash", () => {
      const chain = buildAuditChain([payload(), payload({ action: "B" }), payload({ action: "C" })]);
      expect(chain[1].prevHash).toBe(chain[0].entryHash);
      expect(chain[2].prevHash).toBe(chain[1].entryHash);
      expect(verifyChain(chain)).toBe(true);
    });

    it("treats an empty chain as vacuously valid", () => {
      expect(verifyChain([])).toBe(true);
    });

    it("detects a tampered payload", () => {
      const chain = buildAuditChain([payload(), payload({ action: "B" })]);
      const tampered = [...chain];
      tampered[0] = { ...chain[0], payload: payload({ action: "HACKED" }) };
      expect(verifyChain(tampered)).toBe(false);
    });

    it("detects a tampered entryHash", () => {
      const chain = buildAuditChain([payload(), payload({ action: "B" })]);
      const tampered = [...chain];
      tampered[1] = { ...chain[1], entryHash: "f".repeat(64) };
      expect(verifyChain(tampered)).toBe(false);
    });

    it("detects a mid-chain deletion (broken link)", () => {
      const chain = buildAuditChain([payload(), payload({ action: "B" }), payload({ action: "C" })]);
      const withoutMiddle = [chain[0], chain[2]];
      expect(verifyChain(withoutMiddle)).toBe(false);
    });

    it("detects an inserted entry", () => {
      const chain = buildAuditChain([payload(), payload({ action: "B" })]);
      const rogue = appendToChain("d".repeat(64), 1, payload({ action: "ROGUE" }));
      const withInsert = [chain[0], rogue, chain[1]];
      expect(verifyChain(withInsert)).toBe(false);
    });
  });

  describe("appendToChain", () => {
    it("extends a chain consistently with buildAuditChain", () => {
      const built = buildAuditChain([payload(), payload({ action: "B" })]);
      const head = buildAuditChain([payload()]);
      const appended = appendToChain(head[0].entryHash, 1, payload({ action: "B" }));
      expect(appended.entryHash).toBe(built[1].entryHash);
      expect(verifyChain([head[0], appended])).toBe(true);
    });
  });
});
