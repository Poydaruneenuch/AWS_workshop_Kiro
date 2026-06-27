/**
 * ClosePoll — use case backing `POST /api/v1/admin/elections/{id}/close`.
 *
 * Manually closes an election's poll (OPEN | PAUSED → CLOSED, terminal),
 * publishes `admin.poll.closed` (EventBus / outbox), and records an audit
 * entry. This is the manual counterpart to the time-based trigger from
 * {@link PollSchedulerPort}.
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

/** Request to close an election's poll. */
export interface ClosePollRequest {
  /** The election whose poll to close. */
  readonly electionId: string;
}

/** Result of a successful close. */
export interface ClosePollResult {
  /** The election whose poll was closed. */
  readonly electionId: string;
  /** The resulting state (always CLOSED on success). */
  readonly state: PollScheduleState;
}

/** Collaborators required by {@link ClosePoll}. */
export interface ClosePollDeps {
  readonly repository: ElectionRepositoryPort;
  readonly eventBus: EventBus;
  readonly auditWriter: AuditWriter;
  readonly clock: Clock;
}

/** Use case: manually close a poll and publish the closed event. */
export class ClosePoll {
  constructor(private readonly deps: ClosePollDeps) {}

  async execute(request: ClosePollRequest): Promise<Result<ClosePollResult, AppError>> {
    const schedule = await this.deps.repository.loadPollScheduleByElection(request.electionId);
    if (schedule === null) {
      return err(
        new NotFoundError("ไม่พบตารางเปิด-ปิดหีบสำหรับการเลือกตั้งนี้", {
          details: { electionId: request.electionId },
        }),
      );
    }

    const now = this.deps.clock.now();
    const closed = schedule.close(now);
    if (closed.isErr()) {
      return err(closed.error);
    }

    await this.deps.repository.savePollSchedule(schedule);

    for (const event of schedule.pullDomainEvents()) {
      await this.deps.eventBus.publish(toEventEnvelope(event));
    }

    await this.deps.auditWriter.record({
      actorType: ActorType.EC_ADMIN,
      action: "PollClosed",
      entityRef: request.electionId,
      metadata: { scheduleId: schedule.id },
    });

    return ok({ electionId: request.electionId, state: schedule.state });
  }
}
