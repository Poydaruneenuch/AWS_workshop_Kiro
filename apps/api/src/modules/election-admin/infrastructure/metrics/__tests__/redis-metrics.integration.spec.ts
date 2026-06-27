/**
 * Integration test (task 4.3) — RedisMetricsAggregator against a real Redis
 * started via Testcontainers, driven through the real foundation EventBus.
 *
 * Verifies that:
 *   - `crypto.vote.submitted` events increment citywide + per-district turnout;
 *   - security events land on the capped list with running counters;
 *   - `getSnapshot` reads the aggregated counters (with eligible-voter
 *     denominators and system-health vitals).
 *
 * Vitest tier: integration project (matched by
 * `**\/infrastructure/**\/__tests__/**`), excluded from the unit tier — it
 * requires Docker, and skips gracefully when Docker is unavailable.
 */
import { Redis } from "ioredis";
import { GenericContainer, type StartedTestContainer } from "testcontainers";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import type { DomainEventEnvelope } from "@election/shared-types";

import { EventEmitter2EventBus } from "../../../../../core/infrastructure/messaging";
import { RedisMetricsAggregator } from "../redis-metrics.aggregator";

const REDIS_PORT = 6379;
const ELECTION = "election-2569";

let voteSeq = 0;
function voteSubmitted(
  payload: { electionId?: string; districtCode?: string },
): DomainEventEnvelope {
  voteSeq += 1;
  return {
    eventId: `vote-${voteSeq}`,
    eventName: "crypto.vote.submitted",
    version: 1,
    aggregateId: `vote-${voteSeq}`,
    occurredAt: new Date(Date.UTC(2026, 4, 1, 1, 0, voteSeq)).toISOString(),
    payload,
  };
}

let secSeq = 0;
function securityEvent(
  payload: { electionId?: string; severity?: string },
): DomainEventEnvelope {
  secSeq += 1;
  return {
    eventId: `sec-${secSeq}`,
    eventName: "security.alert.raised",
    version: 1,
    aggregateId: `sec-${secSeq}`,
    occurredAt: new Date(Date.UTC(2026, 4, 1, 2, 0, secSeq)).toISOString(),
    payload,
  };
}

describe("RedisMetricsAggregator (integration)", () => {
  let container: StartedTestContainer | undefined;
  let client: Redis;
  let bus: EventEmitter2EventBus;
  let aggregator: RedisMetricsAggregator;
  let dockerAvailable = false;

  beforeAll(async () => {
    try {
      container = await new GenericContainer("redis:7")
        .withExposedPorts(REDIS_PORT)
        .start();
      client = new Redis({
        host: container.getHost(),
        port: container.getMappedPort(REDIS_PORT),
        maxRetriesPerRequest: 2,
      });
      dockerAvailable = true;
    } catch (error) {
      // Docker not available in this environment — tests below self-skip.
      console.warn("[skip] Docker/Redis unavailable for integration test:", error);
    }
  }, 120_000);

  afterAll(async () => {
    aggregator?.stop();
    await client?.quit();
    await container?.stop();
  });

  afterEach(async () => {
    aggregator?.stop();
    if (dockerAvailable) {
      await client.flushall();
    }
  });

  /** Builds a freshly-subscribed aggregator wired to a real EventBus. */
  function makeAggregator(): RedisMetricsAggregator {
    bus = new EventEmitter2EventBus();
    aggregator = new RedisMetricsAggregator({ redis: client, eventBus: bus });
    aggregator.start();
    return aggregator;
  }

  it("aggregates turnout from vote-submitted events and reads the snapshot", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const agg = makeAggregator();
    await agg.setEligibleVoters(ELECTION, 1000);
    await agg.setDistrictEligibleVoters(ELECTION, "BKK-01", 400);

    await bus.publish(voteSubmitted({ electionId: ELECTION, districtCode: "BKK-01" }));
    await bus.publish(voteSubmitted({ electionId: ELECTION, districtCode: "BKK-01" }));
    await bus.publish(voteSubmitted({ electionId: ELECTION, districtCode: "BKK-02" }));
    await bus.publish(voteSubmitted({ electionId: ELECTION })); // citywide only

    const snapshot = await agg.getSnapshot(ELECTION);

    expect(snapshot.electionId).toBe(ELECTION);
    expect(snapshot.turnout.totalVotes).toBe(4);
    expect(snapshot.turnout.eligibleVoters).toBe(1000);
    expect(snapshot.turnout.turnoutPercentage).toBeCloseTo(0.4, 5);

    const byCode = Object.fromEntries(
      snapshot.byDistrict.map((d) => [d.districtCode, d]),
    );
    expect(byCode["BKK-01"].totalVotes).toBe(2);
    expect(byCode["BKK-01"].turnoutPercentage).toBeCloseTo(0.5, 5);
    expect(byCode["BKK-02"].totalVotes).toBe(1);
  });

  it("ignores vote events without an electionId", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const agg = makeAggregator();

    await bus.publish(voteSubmitted({ districtCode: "BKK-01" }));

    const snapshot = await agg.getSnapshot(ELECTION);
    expect(snapshot.turnout.totalVotes).toBe(0);
    expect(snapshot.byDistrict).toHaveLength(0);
  });

  it("records security events with running total/critical counters", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const agg = makeAggregator();

    await bus.publish(securityEvent({ electionId: ELECTION, severity: "WARNING" }));
    await bus.publish(securityEvent({ electionId: ELECTION, severity: "CRITICAL" }));
    await bus.publish(securityEvent({ electionId: ELECTION, severity: "INFO" }));

    const snapshot = await agg.getSnapshot(ELECTION);

    expect(snapshot.securityEvents.total).toBe(3);
    expect(snapshot.securityEvents.critical).toBe(1);
    expect(snapshot.securityEvents.lastEventAt).not.toBeNull();
  });

  it("returns a default HEALTHY snapshot before any events", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const agg = makeAggregator();

    const snapshot = await agg.getSnapshot(ELECTION);

    expect(snapshot.turnout.totalVotes).toBe(0);
    expect(snapshot.turnout.turnoutPercentage).toBe(0);
    expect(snapshot.byDistrict).toHaveLength(0);
    expect(snapshot.systemHealth.status).toBe("HEALTHY");
    expect(snapshot.securityEvents).toEqual({
      total: 0,
      critical: 0,
      lastEventAt: null,
    });
    expect(typeof snapshot.capturedAt).toBe("string");
  });

  it("surfaces published system-health vitals", async (ctx) => {
    if (!dockerAvailable) {
      ctx.skip();
      return;
    }
    const agg = makeAggregator();
    await agg.setSystemHealth(ELECTION, {
      status: "DEGRADED",
      activeSessions: 1200,
      avgResponseTimeMs: 350,
      errorRate: 0.02,
    });

    const snapshot = await agg.getSnapshot(ELECTION);

    expect(snapshot.systemHealth.status).toBe("DEGRADED");
    expect(snapshot.systemHealth.activeSessions).toBe(1200);
    expect(snapshot.systemHealth.avgResponseTimeMs).toBe(350);
    expect(snapshot.systemHealth.errorRate).toBeCloseTo(0.02, 5);
  });
});
