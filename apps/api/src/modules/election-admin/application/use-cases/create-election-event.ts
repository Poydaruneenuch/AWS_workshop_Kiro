/**
 * CreateElectionEvent — use case backing `POST /api/v1/admin/elections`.
 *
 * Creates a new {@link Election} in {@link ElectionStatus.DRAFT} and persists it
 * via {@link ElectionRepositoryPort}, then records an audit entry
 * (AuditWriter). The election id may be supplied by the caller or generated
 * here (UUID) when omitted.
 *
 * Orchestration only: depends solely on ports + the domain. Pure TypeScript —
 * no framework / IO imports.
 */

import type { AuditWriter, Clock } from "@election/shared-types";
import { ActorType } from "@election/shared-types";

import { AppError, Result, ok, err } from "../../../../core/domain";
import { Election, ElectionStatus } from "../../domain";
import type { ElectionRepositoryPort } from "../ports";

/** Request to create a new election event. */
export interface CreateElectionEventRequest {
  /** Election name (e.g. "เลือกตั้งผู้ว่าฯ กทม. 2569"). */
  readonly name: string;
  /** Optional caller-supplied id; a UUID is generated when omitted. */
  readonly electionId?: string;
}

/** Result of a successful election creation. */
export interface CreateElectionEventResult {
  /** The new election's id. */
  readonly electionId: string;
  /** The resulting status (always DRAFT on success). */
  readonly status: ElectionStatus;
}

/** Collaborators required by {@link CreateElectionEvent}. */
export interface CreateElectionEventDeps {
  readonly repository: ElectionRepositoryPort;
  readonly auditWriter: AuditWriter;
  readonly clock: Clock;
}

/** Use case: create a DRAFT election and persist it. */
export class CreateElectionEvent {
  constructor(private readonly deps: CreateElectionEventDeps) {}

  async execute(request: CreateElectionEventRequest): Promise<Result<CreateElectionEventResult, AppError>> {
    const now = this.deps.clock.now();
    const electionId = request.electionId ?? globalThis.crypto.randomUUID();

    const electionResult = Election.create(electionId, request.name, now);
    if (electionResult.isErr()) {
      return err(electionResult.error);
    }
    const election = electionResult.value;

    await this.deps.repository.saveElection(election);

    await this.deps.auditWriter.record({
      actorType: ActorType.EC_ADMIN,
      action: "ElectionCreated",
      entityRef: election.id,
      metadata: { name: election.name, status: election.status },
    });

    return ok({ electionId: election.id, status: election.status });
  }
}
