import { describe, it, expect } from "vitest";

import { ReconciliationPolicy, type ReconcilableCast } from "../reconciliation-policy";
import { VoteCastState } from "../vote-cast-state";

const pending = (voterId: string, electionId: string): ReconcilableCast => ({
  voterId,
  electionId,
  state: VoteCastState.PENDING_RECONCILIATION,
});

describe("ReconciliationPolicy.reconcile", () => {
  it("resolves a pending cast with a matching booth record to DUPLICATE_DETECTED", () => {
    const out = ReconciliationPolicy.reconcile(
      [pending("v1", "e1")],
      [{ voterId: "v1", electionId: "e1" }],
    );
    expect(out[0].state).toBe(VoteCastState.DUPLICATE_DETECTED);
  });

  it("resolves a pending cast with no matching booth record to RECONCILED", () => {
    const out = ReconciliationPolicy.reconcile(
      [pending("v1", "e1")],
      [{ voterId: "v2", electionId: "e1" }],
    );
    expect(out[0].state).toBe(VoteCastState.RECONCILED);
  });

  it("matches booth records on BOTH voterId and electionId", () => {
    const out = ReconciliationPolicy.reconcile(
      [pending("v1", "e1"), pending("v1", "e2")],
      [{ voterId: "v1", electionId: "e2" }],
    );
    expect(out[0].state).toBe(VoteCastState.RECONCILED); // e1 not in booth
    expect(out[1].state).toBe(VoteCastState.DUPLICATE_DETECTED); // e2 in booth
  });

  it("leaves already-terminal casts unchanged (no regression)", () => {
    const casts: ReconcilableCast[] = [
      { voterId: "v1", electionId: "e1", state: VoteCastState.CONFIRMED },
      { voterId: "v2", electionId: "e1", state: VoteCastState.RECONCILED },
      { voterId: "v3", electionId: "e1", state: VoteCastState.DUPLICATE_DETECTED },
    ];
    const out = ReconciliationPolicy.reconcile(casts, [{ voterId: "v1", electionId: "e1" }]);
    expect(out.map((o) => o.state)).toEqual([
      VoteCastState.CONFIRMED,
      VoteCastState.RECONCILED,
      VoteCastState.DUPLICATE_DETECTED,
    ]);
  });

  it("handles an empty set", () => {
    expect(ReconciliationPolicy.reconcile([], [])).toEqual([]);
  });

  it("preserves input order", () => {
    const out = ReconciliationPolicy.reconcile(
      [pending("v3", "e1"), pending("v1", "e1"), pending("v2", "e1")],
      [],
    );
    expect(out.map((o) => o.voterId)).toEqual(["v3", "v1", "v2"]);
  });
});
