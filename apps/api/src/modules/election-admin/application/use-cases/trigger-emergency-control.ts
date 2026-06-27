/**
 * TriggerEmergencyControl — use case backing `POST /api/v1/admin/elections/{id}/emergency`.
 *
 * Applies an emergency control to a running poll:
 *   - PAUSE  → OPEN → PAUSED; publishes `admin.poll.paused`.
 *   - RESUME → PAUSED → OPEN; publishes `admin.poll.opened` (the domain
 *              `resume` records no event, so the use case emits it).
 *   - EXTEND → moves the close instant strictly forward (monotonic — P-EA2),
 *              reschedules the close trigger, and publishes `admin.poll.extended`.
 *
 * Persists the mutated {@link PollSchedule}, publishes recorded domain events
 * (EventBus / outbox), and records an audit entry.
 *
 * Orchestration only: depends solely on ports + the domain. Pure TypeScript —
 * no framework / IO imports.
 */

import type { AuditWriter, Clock, EventBus } from "@election/shared-types";
import { ActorType } from "@election/shared-types";

import { AppError, Result, ok, err } from "../../../../core/domain";
import { NotFoundError, ValidationError } from "../../../../core/domain";
import { PollOpenedEvent, PollScheduleState } from "../../domain";
import type { ElectionRepositoryPort, PollSchedulerPort } from "../ports";
import { toEventEnvelope } from "../support/event-envelope";

/** The emergency control action requested. */
export type EmergencyAction = "PAUSE" | "RESUME" | "EXTEND";

/** Request to trigger an emergency control on an election's poll. */
export interface TriggerEmergencyControlRequest {
  /** The election whose poll to control. */
  readonly electionId: string;
  /** The control to apply. */
  readonly action: EmergencyAction;
  /** New close instant; required (and must be strictly later) for EXTEND. */
  readonly newCloseAt?: Date;
}

/** Result of a successful emergency control. */
export interface TriggerEmergencyControlResult {
  /** The affected election. */
  readonly electionId: string;
  /** The action applied. */
  readonly action: EmergencyAction;
  /** The resulting poll state. */
  readonly state: PollScheduleState;
  /** The (possibly extended) close instant (ISO-8601). */
  readonly closeAt: string;
}

/** Collaborators required by {@link TriggerEmergencyControl}. */
export interface TriggerEmergencyControlDeps {
  readonly repository: ElectionRepositoryPort;
  readonly scheduler: PollSchedulerPort;
  readonly eventBus: EventBus;
  readonly auditWriter: AuditWriter;
  readonly clock: Clock;
}

/** Use case: apply PAUSE / RESUME / EXTEND emergency controls to a poll. */
export class TriggerEmergencyControl {
  constructor(private readonly deps: TriggerEmergencyControlDeps) {}

  async execute(
    request: TriggerEmergencyControlRequest,
  ): Promise<Result<TriggerEmergencyControlResult, AppError>> {
    const schedule = await this.deps.repository.loadPollScheduleByElection(request.electionId);
    if (schedule === null) {
      return err(
        new NotFoundError("ไม่พบตารางเปิด-ปิดหีบสำหรับการเลือกตั้งนี้", {
          details: { electionId: request.electionId },
        }),
      );
    }

    const now = this.deps.clock.now();
    let extended = false;

    switch (request.action) {
      case "PAUSE": {
        const result = schedule.pause(now);
        if (result.isErr()) {
          return err(result.error);
        }
        break;
      }
      case "RESUME": {
        const result = schedule.resume();
        if (result.isErr()) {
          return err(result.error);
        }
        break;
      }
      case "EXTEND": {
        if (request.newCloseAt === undefined) {
          return err(new ValidationError("EXTEND ต้องระบุเวลาปิดใหม่ (newCloseAt)"));
        }
        const result = schedule.extend(request.newCloseAt, now);
        if (result.isErr()) {
          return err(result.error);
        }
        extended = true;
        break;
      }
      default: {
        return err(new ValidationError("ไม่รู้จักคำสั่งฉุกเฉินที่ระบุ", { details: { action: request.action } }));
      }
    }

    await this.deps.repository.savePollSchedule(schedule);

    // Publish events recorded by the aggregate (paused / extended).
    for (const event of schedule.pullDomainEvents()) {
      await this.deps.eventBus.publish(toEventEnvelope(event));
    }

    // RESUME records no domain event; emit admin.poll.opened explicitly.
    if (request.action === "RESUME") {
      const openedEvent = new PollOpenedEvent(
        schedule.id,
        schedule.electionId,
        schedule.openAt,
        schedule.closeAt,
        now,
      );
      await this.deps.eventBus.publish(toEventEnvelope(openedEvent));
    }

    // EXTEND moves the authoritative close instant forward — reschedule the trigger.
    if (extended) {
      await this.deps.scheduler.scheduleClose(schedule.electionId, schedule.closeAt);
    }

    await this.deps.auditWriter.record({
      actorType: ActorType.EC_ADMIN,
      action: `Emergency${request.action}`,
      entityRef: request.electionId,
      metadata: { scheduleId: schedule.id, state: schedule.state, closeAt: schedule.closeAt.toISOString() },
    });

    return ok({
      electionId: request.electionId,
      action: request.action,
      state: schedule.state,
      closeAt: schedule.closeAt.toISOString(),
    });
  }
}
