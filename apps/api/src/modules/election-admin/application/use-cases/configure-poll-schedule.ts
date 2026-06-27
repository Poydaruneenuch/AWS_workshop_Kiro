/**
 * ConfigurePollSchedule — use case backing `PUT /api/v1/admin/elections/{id}/schedule`.
 *
 * Sets the open/close window for an existing election, creating a
 * {@link PollSchedule} in {@link PollScheduleState.SCHEDULED} (the
 * {@link TimeWindow} value object enforces `openAt < closeAt`). It persists the
 * schedule via {@link ElectionRepositoryPort}, programs the open/close triggers
 * through {@link PollSchedulerPort}, and records an audit entry.
 *
 * Orchestration only: depends solely on ports + the domain. Pure TypeScript —
 * no framework / IO imports.
 */

import type { AuditWriter, Clock } from "@election/shared-types";
import { ActorType } from "@election/shared-types";

import { AppError, Result, ok, err } from "../../../../core/domain";
import { NotFoundError } from "../../../../core/domain";
import { PollSchedule, PollScheduleState } from "../../domain";
import type { ElectionRepositoryPort, PollSchedulerPort } from "../ports";

/** Request to configure an election's poll schedule. */
export interface ConfigurePollScheduleRequest {
  /** The election to schedule. */
  readonly electionId: string;
  /** Window open instant. */
  readonly openAt: Date;
  /** Window close instant (must be after `openAt`). */
  readonly closeAt: Date;
  /** Optional caller-supplied schedule id; a UUID is generated when omitted. */
  readonly scheduleId?: string;
}

/** Result of a successful schedule configuration. */
export interface ConfigurePollScheduleResult {
  /** The schedule's id. */
  readonly scheduleId: string;
  /** The resulting state (always SCHEDULED on success). */
  readonly state: PollScheduleState;
}

/** Collaborators required by {@link ConfigurePollSchedule}. */
export interface ConfigurePollScheduleDeps {
  readonly repository: ElectionRepositoryPort;
  readonly scheduler: PollSchedulerPort;
  readonly auditWriter: AuditWriter;
  readonly clock: Clock;
}

/** Use case: configure (or re-configure) an election's poll schedule. */
export class ConfigurePollSchedule {
  constructor(private readonly deps: ConfigurePollScheduleDeps) {}

  async execute(
    request: ConfigurePollScheduleRequest,
  ): Promise<Result<ConfigurePollScheduleResult, AppError>> {
    const election = await this.deps.repository.loadElection(request.electionId);
    if (election === null) {
      return err(new NotFoundError("ไม่พบการเลือกตั้งที่ระบุ", { details: { electionId: request.electionId } }));
    }

    const scheduleId = request.scheduleId ?? globalThis.crypto.randomUUID();
    const scheduleResult = PollSchedule.schedule(scheduleId, request.electionId, request.openAt, request.closeAt);
    if (scheduleResult.isErr()) {
      return err(scheduleResult.error);
    }
    const schedule = scheduleResult.value;

    await this.deps.repository.savePollSchedule(schedule);

    // Program the time-based triggers (authoritative check remains on-request).
    await this.deps.scheduler.scheduleOpen(request.electionId, schedule.openAt);
    await this.deps.scheduler.scheduleClose(request.electionId, schedule.closeAt);

    await this.deps.auditWriter.record({
      actorType: ActorType.EC_ADMIN,
      action: "PollScheduleConfigured",
      entityRef: request.electionId,
      metadata: {
        scheduleId: schedule.id,
        openAt: schedule.openAt.toISOString(),
        closeAt: schedule.closeAt.toISOString(),
      },
    });

    return ok({ scheduleId: schedule.id, state: schedule.state });
  }
}
