/**
 * GetMonitorSnapshot — use case backing `GET /api/v1/admin/monitor/snapshot`
 * (and the periodic push of the SSE `/monitor/stream`).
 *
 * Reads the current real-time monitor snapshot for an election via the
 * {@link MetricsAggregatorPort} (Redis-backed in infrastructure). Pure
 * orchestration: no business rules, just a read.
 *
 * Pure TypeScript — no framework / IO imports.
 */

import { AppError, Result, ok } from "../../../../core/domain";
import type { MetricsAggregatorPort, MonitorSnapshot } from "../ports";

/** Request for an election's monitor snapshot. */
export interface GetMonitorSnapshotRequest {
  /** The election to read metrics for. */
  readonly electionId: string;
}

/** Collaborators required by {@link GetMonitorSnapshot}. */
export interface GetMonitorSnapshotDeps {
  readonly metrics: MetricsAggregatorPort;
}

/** Use case: read the current monitor snapshot for an election. */
export class GetMonitorSnapshot {
  constructor(private readonly deps: GetMonitorSnapshotDeps) {}

  async execute(request: GetMonitorSnapshotRequest): Promise<Result<MonitorSnapshot, AppError>> {
    const snapshot = await this.deps.metrics.getSnapshot(request.electionId);
    return ok(snapshot);
  }
}
