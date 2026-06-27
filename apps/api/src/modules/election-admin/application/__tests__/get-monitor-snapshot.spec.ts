/**
 * Unit tests — GetMonitorSnapshot use case. Runs in the `unit` Vitest project
 * (no IO).
 */

import { describe, expect, it } from "vitest";

import { GetMonitorSnapshot } from "../index";
import { StubMetricsAggregator, sampleSnapshot } from "./fakes";

describe("GetMonitorSnapshot", () => {
  it("returns the snapshot read from the metrics aggregator", async () => {
    const metrics = new StubMetricsAggregator(sampleSnapshot);
    const useCase = new GetMonitorSnapshot({ metrics });

    const result = await useCase.execute({ electionId: "el-1" });

    expect(result.isOk()).toBe(true);
    expect(result.unwrap()).toEqual(sampleSnapshot("el-1"));
    expect(metrics.requested).toEqual(["el-1"]);
  });
});
