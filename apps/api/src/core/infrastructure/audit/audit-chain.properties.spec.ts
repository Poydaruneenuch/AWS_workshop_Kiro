/**
 * Correctness property P1 — Audit hash chain integrity (correctness.md).
 *
 * Property: for any sequence of audit payloads, the chain built with
 * `entryHash = hash(prevHash + canonical(payload))` verifies, and **every**
 * tamper (modifying any single entry) breaks verification:
 *
 *     const chain = buildAuditChain(payloads);
 *     verifyChain(chain) === true
 *     ∀ i. verifyChain(tamperAt(chain, i)) === false
 *
 * Security-critical (US-016): run with 1000 iterations per correctness.md
 * ("security-critical เช่น P1 ใช้ 1000"). fast-check under the Vitest `pbt`
 * project. Pure core — no NestJS / Prisma.
 */
import { describe, expect, it } from "vitest";
import fc from "fast-check";

import {
  buildAuditChain,
  verifyChain,
  type AuditChainEntry,
  type AuditChainPayload,
} from "./audit-hash-chain";

/** Security-critical property → 1000 runs (correctness.md Test Configuration). */
const NUM_RUNS = 1000;

/** actorType ∈ data-model.md ActorType set. */
const actorTypeArb = fc.constantFrom("VOTER", "EC_ADMIN", "OBSERVER", "SYSTEM");

/** Non-sensitive metadata — includes unicode (Thai) keys/values per edge cases. */
const metadataArb = fc.dictionary(
  fc.string(),
  fc.oneof(
    fc.string(),
    fc.integer(),
    fc.boolean(),
    fc.constant("เลือกตั้ง"),
    fc.constantFrom("BKK-01", "ผู้ว่าฯ", "สก."),
  ),
  { maxKeys: 5 },
);

/** Generator: a single audit payload (random action / actorType / metadata). */
const auditPayloadArb: fc.Arbitrary<AuditChainPayload> = fc.record(
  {
    actorType: actorTypeArb,
    action: fc.string({ minLength: 1, maxLength: 40 }),
    entityRef: fc.option(fc.string(), { nil: undefined }),
    occurredAt: fc
      .date({ min: new Date("2020-01-01T00:00:00.000Z"), max: new Date("2030-01-01T00:00:00.000Z") })
      .map((d) => d.toISOString()),
    metadata: fc.option(metadataArb, { nil: undefined }),
  },
  { requiredKeys: ["actorType", "action", "occurredAt"] },
);

/**
 * Tampers with the entry at index `i` by mutating its payload's `action` in a
 * way guaranteed to change the canonical form, while leaving the stored
 * `entryHash` untouched — so the recomputed hash must diverge.
 */
function tamperAt(
  chain: ReadonlyArray<AuditChainEntry>,
  i: number,
): AuditChainEntry[] {
  const tampered = [...chain];
  const target = chain[i];
  tampered[i] = {
    ...target,
    payload: { ...target.payload, action: `${target.payload.action}\u0000TAMPERED` },
  };
  return tampered;
}

describe("P1: Audit hash chain integrity", () => {
  it("builds a verifiable chain and every tamper breaks verification", () => {
    fc.assert(
      fc.property(
        fc.array(auditPayloadArb, { minLength: 1, maxLength: 200 }),
        (payloads) => {
          const chain = buildAuditChain(payloads);
          // The untampered chain verifies.
          expect(verifyChain(chain)).toBe(true);
          // Every single-entry tamper is detected.
          for (let i = 0; i < chain.length; i++) {
            expect(verifyChain(tamperAt(chain, i))).toBe(false);
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("detects swapping any two distinct adjacent entries", () => {
    fc.assert(
      fc.property(
        fc.array(auditPayloadArb, { minLength: 2, maxLength: 50 }),
        (payloads) => {
          const chain = buildAuditChain(payloads);
          for (let i = 0; i + 1 < chain.length; i++) {
            const swapped = [...chain];
            [swapped[i], swapped[i + 1]] = [swapped[i + 1], swapped[i]];
            // A swap only stays valid if the two entries are byte-identical;
            // otherwise the prevHash links break.
            if (swapped[i].entryHash !== chain[i].entryHash) {
              expect(verifyChain(swapped)).toBe(false);
            }
          }
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });

  it("detects a mid-chain deletion", () => {
    fc.assert(
      fc.property(
        fc.array(auditPayloadArb, { minLength: 2, maxLength: 50 }),
        fc.nat(),
        (payloads, seed) => {
          const chain = buildAuditChain(payloads);
          // Delete an entry that is not the tail (tail truncation is detected by
          // an external anchor, not by the chain alone — see module docs).
          const idx = seed % (chain.length - 1);
          const withDeletion = [...chain.slice(0, idx), ...chain.slice(idx + 1)];
          expect(verifyChain(withDeletion)).toBe(false);
        },
      ),
      { numRuns: NUM_RUNS },
    );
  });
});
