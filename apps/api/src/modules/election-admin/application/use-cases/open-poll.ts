/**
 * OpenPoll — use case backing `POST /api/v1/admin/elections/{id}/open`.
 *
 * Manually opens an election's poll (SCHEDULED → OPEN), publishes
 * `admin.poll.opened` (EventBus / outbox), and records an audit entry. This is
 * the manual counterpart to the time-based trigger from {@link PollSchedulerPort}.
 *
 * Orchestration only: depends solely on ports + the domain. Pure TypeScript —
 * no framework / IO imports.
 */

import type { AuditWriter, Clock, EventBus } from "@election/shared-types";
import { ActorType } from "@election/shared-types";

import { AppError, Result, ok, err } from "../../../../core/domain";
import { NotFoundError } from "../../../../core/domain";
import { PollScheduleState } from "../../domain";
import type { ElectionRepositoryPort } from "../ports";
import { toEventEnvelope } from "../support/event-envelope";

/** Request to open an election's poll. */
export interface OpenPollRequest {
  /** The election whose poll to open. */
  readonly electionId: string;
}

/** Result of a successful open. */
export interface OpenPollResult {
  /** The election whose poll was opened. */
  readonly electionId: string;
  /** The resulting state (always OPEN on success). */
  readonly state: PollScheduleState;
}

/** Collaborators required by {@link OpenPoll}. */
export interface OpenPollDeps {
  readonly repository: ElectionRepositoryPort;
  readonly eventBus: EventBus;
  readonly auditWriter: AuditWriter;
  readonly clock: Clock;
}

/** Use case: manually open a poll and publish the opened event. */
export class OpenPoll {
  constructor(private readonly deps: OpenPollDeps) {}

  async execute(request: OpenPollRequest): Promise<Result<OpenPollResult, AppError>> {
    const schedule = await this.deps.repository.loadPollScheduleByElection(request.electionId);
    if (schedule === null) {
      return err(
        new NotFoundError("ไม่พบตารางเปิด-ปิดหีบสำหรับการเลือกตั้งนี้", {
          details: { electionId: request.electionId },
        }),
      );
    }

    const now = this.deps.clock.now();
    const opened = schedule.open(now);
    if (opened.isErr()) {
      return err(opened.error);
    }

    await this.deps.repository.savePollSchedule(schedule);

    for (const event of schedule.pullDomainEvents()) {
      await this.deps.eventBus.publish(toEventEnvelope(event));
    }

    await this.deps.auditWriter.record({
      actorType: ActorType.EC_ADMIN,
      action: "PollOpened",
      entityRef: request.electionId,
      metadata: { scheduleId: schedule.id },
    });

    return ok({ electionId: request.electionId, state: schedule.state });
  }
}
