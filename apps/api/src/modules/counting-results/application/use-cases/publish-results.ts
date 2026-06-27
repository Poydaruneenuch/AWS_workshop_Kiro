/**
 * PublishResults — releases an election's decrypted results for public reading
 * (US-014). It transitions the {@link TallySession} DECRYPTED → PUBLISHED,
 * publishes `counting.results.published` (consumed by public-dashboard), and
 * audits the publication. The universal-verifiability transcript (per-trustee
 * DLEQ proofs + Merkle root) was assembled and persisted with the
 * {@link TallyResult} during {@link TallyVotes}; publishing makes it (and the
 * results) publicly readable.
 *
 * Flow:
 *   1. load the {@link TallySession}; `null` → fail closed ({@link NotFoundError});
 *   2. `session.markPublished(now)` (rejected unless DECRYPTED — ConflictError);
 *   3. save the session ({@link TallyResultRepository.saveSession}); publish the
 *      pulled `counting.results.published`; audit (no identity).
 *
 * Orchestration only. Pure TypeScript — no framework / IO imports.
 */
import type { AuditWriter, Clock, EventBus } from "@election/shared-types";
import { ActorType } from "@election/shared-types";

import { AppError, NotFoundError, Result, ok, err } from "../../../../core/domain";
import type { TallyResultRepository } from "../ports";
import { toEventEnvelope } from "../support/event-envelope";

/** Request to publish an election's results (EC_ADMIN-triggered). */
export interface PublishResultsRequest {
  /** Election whose results to publish. */
  readonly electionId: string;
  /** When the results are published (defaults to the clock). */
  readonly now?: Date;
}

/** Result of publishing the results. */
export interface PublishResultsResult {
  /** The session state after publication (`"PUBLISHED"`). */
  readonly state: string;
  /** When the results were published (ISO-8601). */
  readonly publishedAt: string;
}

/** Collaborators required by {@link PublishResults}. */
export interface PublishResultsDeps {
  readonly results: TallyResultRepository;
  readonly eventBus: EventBus;
  readonly auditWriter: AuditWriter;
  readonly clock: Clock;
}

/** Use case: publish an election's decrypted results + transcript (US-014). */
export class PublishResults {
  constructor(private readonly deps: PublishResultsDeps) {}

  async execute(request: PublishResultsRequest): Promise<Result<PublishResultsResult, AppError>> {
    const now = request.now ?? this.deps.clock.now();

    const session = await this.deps.results.loadSession(request.electionId);
    if (session === null) {
      return err(
        new NotFoundError("ยังไม่มีรอบการนับ (tally session) สำหรับการเลือกตั้งนี้", {
          details: { electionId: request.electionId },
        }),
      );
    }

    const published = session.markPublished(now);
    if (published.isErr()) {
      return err(published.unwrapErr());
    }

    await this.deps.results.saveSession(session);

    for (const event of session.pullDomainEvents()) {
      await this.deps.eventBus.publish(toEventEnvelope(event));
    }
    await this.deps.auditWriter.record({
      actorType: ActorType.SYSTEM,
      action: "ResultsPublished",
      entityRef: request.electionId,
      metadata: { electionId: request.electionId },
    });

    const publishedAt = session.publishedAt ?? now;
    return ok({ state: session.state, publishedAt: publishedAt.toISOString() });
  }
}
