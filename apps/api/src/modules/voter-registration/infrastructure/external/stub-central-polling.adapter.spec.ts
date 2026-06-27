/**
 * Contract + behaviour tests (task 4.1) for {@link StubCentralPollingAdapter}.
 *
 * Runs the shared {@link runCentralPollingPortContract} harness (the same one
 * the foundation mock satisfies) to assert the `CentralPollingPort`
 * request/response shape (fresh-voter read, idempotent mark, explicit
 * unavailable arm), plus the adapter-specific resilience behaviour: the 2s
 * deadline → `"unavailable"` (`timeout`) fallback (D3-3) and mark idempotency.
 *
 * Pure — no Docker / IO — so it runs in the unit tier. The timeout path is
 * driven with a tiny configured deadline + injected latency to keep it fast.
 */
import { describe, expect, it } from "vitest";

import type { VoterRef } from "@election/shared-types";

import { runCentralPollingPortContract } from "../../../../test/mocks/external/contract";
import {
  DEFAULT_CENTRAL_POLLING_TIMEOUT_MS,
  StubCentralPollingAdapter,
} from "./stub-central-polling.adapter";

const freshVoter = (): VoterRef => ({
  voterId: "11111111-1111-4111-8111-111111111111",
  districtCode: "BKK-01" as never,
});

runCentralPollingPortContract("StubCentralPollingAdapter", () => {
  const adapter = new StubCentralPollingAdapter();
  return {
    adapter,
    freshVoter: freshVoter(),
    makeUnavailable: () => adapter.setUnavailable(true),
  };
});

describe("StubCentralPollingAdapter behaviour", () => {
  it("defaults to the 2s deadline (D3-3)", () => {
    expect(DEFAULT_CENTRAL_POLLING_TIMEOUT_MS).toBe(2_000);
  });

  it("reports a fresh voter as not yet voted", async () => {
    const adapter = new StubCentralPollingAdapter();
    const result = await adapter.checkAlreadyVoted(freshVoter());

    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.hasVoted).toBe(false);
      expect(result.checkedAt).toBe("2026-01-01T00:00:00.000Z");
    }
  });

  it("surfaces a seeded booth cast with its channel", async () => {
    const adapter = new StubCentralPollingAdapter();
    const voter = freshVoter();
    adapter.seedVoted(voter, "polling-station");

    const result = await adapter.checkAlreadyVoted(voter);
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(result.hasVoted).toBe(true);
      expect(result.channel).toBe("polling-station");
    }
  });

  it("marks a voter online idempotently (repeated marks never double-record)", async () => {
    const adapter = new StubCentralPollingAdapter();
    const voter = freshVoter();

    const first = await adapter.markVotedOnline(voter);
    expect(first.status).toBe("ok");
    if (first.status === "ok") expect(first.alreadyMarked).toBe(false);

    const second = await adapter.markVotedOnline(voter);
    expect(second.status).toBe("ok");
    if (second.status === "ok") expect(second.alreadyMarked).toBe(true);

    const third = await adapter.markVotedOnline(voter);
    if (third.status === "ok") expect(third.alreadyMarked).toBe(true);

    const check = await adapter.checkAlreadyVoted(voter);
    if (check.status === "ok") {
      expect(check.hasVoted).toBe(true);
      expect(check.channel).toBe("online");
    }
  });

  it("returns unavailable(timeout) when the backend exceeds the deadline — checkAlreadyVoted", async () => {
    const adapter = new StubCentralPollingAdapter({
      timeoutMs: 20,
      simulatedLatencyMs: 80,
    });

    const result = await adapter.checkAlreadyVoted(freshVoter());
    expect(result.status).toBe("unavailable");
    if (result.status === "unavailable") {
      expect(result.reason).toBe("timeout");
    }
  });

  it("returns unavailable(timeout) when the backend exceeds the deadline — markVotedOnline", async () => {
    const adapter = new StubCentralPollingAdapter({
      timeoutMs: 20,
      simulatedLatencyMs: 80,
    });

    const result = await adapter.markVotedOnline(freshVoter());
    expect(result.status).toBe("unavailable");
    if (result.status === "unavailable") {
      expect(result.reason).toBe("timeout");
    }
  });

  it("completes normally when latency is under the deadline", async () => {
    const adapter = new StubCentralPollingAdapter({
      timeoutMs: 100,
      simulatedLatencyMs: 5,
    });

    const result = await adapter.checkAlreadyVoted(freshVoter());
    expect(result.status).toBe("ok");
  });

  it("short-circuits to unavailable with a configured reason in unavailable mode", async () => {
    const adapter = new StubCentralPollingAdapter();
    adapter.setUnavailable(true, "service_down");

    const check = await adapter.checkAlreadyVoted(freshVoter());
    expect(check.status).toBe("unavailable");
    if (check.status === "unavailable") {
      expect(check.reason).toBe("service_down");
    }

    const mark = await adapter.markVotedOnline(freshVoter());
    expect(mark.status).toBe("unavailable");
    if (mark.status === "unavailable") {
      expect(mark.reason).toBe("service_down");
    }
  });
});
